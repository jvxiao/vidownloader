import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { ParseError, type MediaVariant, type ParseResult, type Platform } from '../types'
import { dedupeVariants, guessExt, qualityLabel } from './shared'

type AnyRecord = Record<string, any>

const execFileAsync = promisify(execFile)

const binary = () => process.env.YTDLP_PATH?.trim() || 'yt-dlp'

/** yt-dlp 是外部进程，探测结果缓存起来，避免每次解析都 fork 一次 */
let statusCache: { available: boolean; version?: string; at: number } | null = null

export async function ytdlpStatus(): Promise<{ available: boolean; version?: string }> {
  if (statusCache && Date.now() - statusCache.at < 5 * 60_000) {
    return { available: statusCache.available, version: statusCache.version }
  }
  try {
    const { stdout } = await execFileAsync(binary(), ['--version'], { timeout: 5_000 })
    statusCache = { available: true, version: stdout.trim(), at: Date.now() }
  } catch {
    statusCache = { available: false, at: Date.now() }
  }
  return { available: statusCache.available, version: statusCache.version }
}

function buildArgs(url: string): string[] {
  const args = [
    '-J',
    '--no-warnings',
    '--no-playlist',
    '--no-progress',
    '--socket-timeout',
    '10',
    '--retries',
    '1',
    // 浏览器 UA，部分站点（Facebook / Instagram）对裸请求会直接 400
    '--user-agent',
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  ]

  const cookies = process.env.YTDLP_COOKIES_FILE?.trim()
  if (cookies) args.push('--cookies', cookies)
  const proxy = process.env.YTDLP_PROXY?.trim()
  if (proxy) args.push('--proxy', proxy)
  const extra = process.env.YTDLP_EXTRA_ARGS?.trim()
  if (extra) args.push(...extra.split(/\s+/).filter(Boolean))

  args.push('--', url)
  return args
}

/** 把 yt-dlp 的 stderr 翻译成站内错误码，前端才好给出可操作提示 */
function translateError(stderr: string, url: string): ParseError {
  const text = stderr.toLowerCase()

  if (/not installed|enoent|command not found/.test(text)) {
    return new ParseError(
      'UNSUPPORTED',
      '服务器未安装 yt-dlp，海外平台需要它来解析。请执行 `pipx install yt-dlp` 或在 Docker 镜像里装好',
      url,
    )
  }
  if (/sign in to confirm|not a bot|confirm you.?re not a bot|cookies are needed|cookie/.test(text)) {
    return new ParseError(
      'PROTECTED',
      '平台要求登录态校验（机器人检测 / 需要 Cookie），请配置 YTDLP_COOKIES_FILE 导出浏览器 cookies.txt 后重试',
      url,
    )
  }
  if (/private video|video unavailable|removed by the uploader|does not exist|inappropriate for some users/.test(text)) {
    return new ParseError('NOT_FOUND', '视频不存在、已删除或为私密内容', url)
  }
  if (/unsupported url/.test(text)) {
    return new ParseError('UNSUPPORTED', 'yt-dlp 不认识这个链接，暂不支持该站点', url)
  }
  if (/geo.?restrict|not available in your country/.test(text)) {
    return new ParseError('PROTECTED', '该视频有地区限制，需要本地出口或代理', url)
  }
  if (/429|too many requests|rate.?limit/.test(text)) {
    return new ParseError('UPSTREAM', '平台限流（429），稍后再试', url)
  }
  if (/http error 50[23]|unable to download (api page|webpage|json metadata)/.test(text)) {
    return new ParseError(
      'UPSTREAM',
      '服务器访问海外平台被拦截或对方不可达（HTTP 5xx）。机房网络常见，配置 YTDLP_PROXY 走代理，或把服务部署到海外节点',
      url,
    )
  }
  if (/http error 403|forbidden|blocked/.test(text)) {
    return new ParseError('PROTECTED', '平台拒绝了服务器 IP（403），建议配代理或 Cookie', url)
  }

  const lastLine = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('ERROR:'))
    .pop()
  return new ParseError('UPSTREAM', lastLine ? lastLine.replace(/^ERROR:\s*/, '') : 'yt-dlp 解析失败', url)
}

/** 调用 yt-dlp 拿完整元信息 JSON */
export async function dumpJson(url: string, timeoutMs = 25_000): Promise<AnyRecord> {
  try {
    const { stdout } = await execFileAsync(binary(), buildArgs(url), {
      timeout: timeoutMs,
      maxBuffer: 48 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, LC_ALL: 'C.UTF-8', PYTHONIOENCODING: 'utf-8' },
    })
    const parsed = JSON.parse(stdout) as AnyRecord
    if (parsed?._type === 'playlist' && Array.isArray(parsed.entries) && parsed.entries.length) {
      const first = parsed.entries.find((entry: AnyRecord) => entry && entry.formats) ?? parsed.entries[0]
      return { ...first, _fromPlaylist: true }
    }
    return parsed
  } catch (error) {
    const err = error as NodeJS.ErrnoException & { stderr?: string; killed?: boolean; code?: string }
    if (err.code === 'ENOENT') {
      throw new ParseError('UNSUPPORTED', '服务器未安装 yt-dlp，海外平台需要它来解析', url)
    }
    if (err.killed) {
      throw new ParseError('TIMEOUT', '海外平台响应太慢，已超时', url)
    }
    throw translateError(err.stderr ?? String(err.message ?? error), url)
  }
}

interface YtFormat {
  format_id?: string
  ext?: string
  url?: string
  protocol?: string
  width?: number
  height?: number
  vcodec?: string
  acodec?: string
  tbr?: number
  abr?: number
  filesize?: number
  filesize_approx?: number
  format_note?: string
}

function isDirectHttp(format: YtFormat): boolean {
  if (!format?.url) return false
  if (format.protocol && !/^https?/.test(format.protocol)) return false
  return /^https?:\/\//.test(format.url)
}

function kindOf(format: YtFormat): 'progressive' | 'video' | 'audio' | 'none' {
  const hasVideo = Boolean(format.vcodec && format.vcodec !== 'none')
  const hasAudio = Boolean(format.acodec && format.acodec !== 'none')
  if (hasVideo && hasAudio) return 'progressive'
  if (hasVideo) return 'video'
  if (hasAudio) return 'audio'
  return 'none'
}

function formatSize(format: YtFormat): number | undefined {
  const size = format.filesize ?? format.filesize_approx
  return size && size > 0 ? size : undefined
}

/**
 * 把所有 yt-dlp 支持的站点映射成统一结构。
 * 思路：优先给「含音轨的单文件」，再补上比单文件更清晰的分离视频轨 + 一条音频轨。
 */
export function mapYtdlpInfo(info: AnyRecord, sourceUrl: string, platform: Platform): ParseResult {
  const formats: YtFormat[] = Array.isArray(info.formats) ? (info.formats as YtFormat[]) : []
  const direct = formats.filter(isDirectHttp)

  const variants: MediaVariant[] = []

  // 1) 含音轨的单文件：按分辨率去重，保留码率最高的那条
  const progressive = new Map<number, YtFormat>()
  for (const format of direct) {
    if (kindOf(format) !== 'progressive') continue
    const height = format.height ?? 0
    const current = progressive.get(height)
    if (!current || (format.tbr ?? 0) > (current.tbr ?? 0)) progressive.set(height, format)
  }

  const progressiveHeights = [...progressive.keys()].sort((a, b) => b - a)
  for (const height of progressiveHeights) {
    const format = progressive.get(height)!
    const url = format.url!
    variants.push({
      id: `p-${format.format_id ?? height}`,
      kind: 'video',
      label: `${qualityLabel(height, format.format_note)} 含音轨`,
      detail: [format.ext?.toUpperCase(), format.tbr ? `${Math.round(format.tbr)}kbps` : ''].filter(Boolean).join(' · '),
      ext: guessExt(url, format.ext === 'webm' ? 'webm' : 'mp4'),
      size: formatSize(format),
      url,
    })
  }

  // 2) 分离视频轨：只补单文件拿不到的高清档位
  const maxProgressive = progressiveHeights[0] ?? 0
  const videoOnly = new Map<number, YtFormat>()
  for (const format of direct) {
    if (kindOf(format) !== 'video') continue
    const height = format.height ?? 0
    if (!height || height <= maxProgressive) continue
    const current = videoOnly.get(height)
    if (!current || (format.tbr ?? 0) > (current.tbr ?? 0)) videoOnly.set(height, format)
  }

  const videoOnlyHeights = [...videoOnly.keys()].sort((a, b) => b - a).slice(0, 4)
  for (const height of videoOnlyHeights) {
    const format = videoOnly.get(height)!
    const url = format.url!
    variants.push({
      id: `v-${format.format_id ?? height}`,
      kind: 'video',
      label: `${qualityLabel(height)} 视频轨`,
      detail: format.ext?.toUpperCase(),
      ext: guessExt(url, format.ext === 'webm' ? 'webm' : 'mp4'),
      size: formatSize(format),
      url,
      needsMerge: true,
    })
  }

  // 3) 音频轨：只有需要合并时才给，避免干扰只想要 mp4 的用户
  if (videoOnlyHeights.length) {
    const audios = direct.filter((format) => kindOf(format) === 'audio')
    audios.sort((a, b) => (b.abr ?? 0) - (a.abr ?? 0))
    const best = audios[0]
    if (best?.url) {
      variants.push({
        id: 'audio',
        kind: 'audio',
        label: '音频轨',
        detail: [best.ext?.toUpperCase(), best.abr ? `${Math.round(best.abr)}kbps` : ''].filter(Boolean).join(' · '),
        ext: guessExt(best.url, 'm4a'),
        size: formatSize(best),
        url: best.url,
        needsMerge: true,
      })
    }
  }

  const notes: string[] = []
  if (videoOnlyHeights.length) {
    notes.push('高清档位是 DASH 分离流，下载视频轨和音频轨后用 ffmpeg 合并：ffmpeg -i v.mp4 -i a.m4a -c copy out.mp4')
  }
  if (info._fromPlaylist) notes.push('这是一个播放列表链接，已解析第一个视频')

  if (!variants.length) {
    throw new ParseError(
      'NOT_FOUND',
      '没有拿到可直接下载的地址，可能需要登录或该内容仅限站内播放',
      sourceUrl,
    )
  }

  const stats = [
    { label: '播放', value: info.view_count },
    { label: '点赞', value: info.like_count },
    { label: '评论', value: info.comment_count },
  ]
    .filter((stat) => Number(stat.value) > 0)
    .map((stat) => ({ label: stat.label, value: String(stat.value) }))

  return {
    platform,
    id: String(info.id ?? ''),
    title: String(info.title ?? info.description ?? '').slice(0, 200) || '未命名视频',
    cover: typeof info.thumbnail === 'string' ? info.thumbnail : undefined,
    author: {
      name: String(info.uploader ?? info.channel ?? info.creator ?? '未知作者'),
      avatar: typeof info.channel_thumbnail === 'string' ? info.channel_thumbnail : undefined,
      uid: info.uploader_id ? String(info.uploader_id) : undefined,
    },
    duration: Number(info.duration) > 0 ? Math.round(Number(info.duration)) : undefined,
    stats: stats.length ? stats : undefined,
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: notes.length ? notes : undefined,
  }
}

/** 海外平台的通用入口：有 yt-dlp 就用，没有就直接给出明确提示 */
export async function parseWithYtdlp(rawUrl: string, platform: Platform): Promise<ParseResult> {
  const status = await ytdlpStatus()
  if (!status.available) {
    throw new ParseError(
      'UNSUPPORTED',
      `${platform === 'facebook' ? 'Facebook' : '该平台'}需要 yt-dlp 支持，服务器上执行 pipx install yt-dlp 即可`,
    )
  }
  const info = await dumpJson(rawUrl)
  return mapYtdlpInfo(info, rawUrl, platform)
}
