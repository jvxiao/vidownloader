import { getJson } from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, guessExt, qualityLabel } from './shared'
import { mapYtdlpInfo, parseWithYtdlp } from './ytdlp'

type AnyRecord = Record<string, any>

/** 支持 watch?v= / youtu.be / shorts / live / embed / 已经带参数的链接 */
export function extractYoutubeId(url: string): string | null {
  const patterns = [
    /youtu\.be\/([A-Za-z0-9_-]{11})/,
    /youtube\.com\/(?:shorts|live|embed|v)\/([A-Za-z0-9_-]{11})/,
    /[?&]v=([A-Za-z0-9_-]{11})/,
  ]
  for (const pattern of patterns) {
    const hit = pattern.exec(url)
    if (hit?.[1]) return hit[1]
  }
  return null
}

function instances(): string[] {
  const configured = process.env.YOUTUBE_API_INSTANCES?.trim()
  if (configured) return configured.split(',').map((item) => item.trim().replace(/\/$/, '')).filter(Boolean)
  // 这两个是社区常用实例，随时可能挂掉，只作为 yt-dlp 失败后的兜底
  return ['https://pipedapi.kavin.rocks', 'https://inv.nadeko.net']
}

/** Piped 给 quality: "1080p"，Invidious 给 resolution: "1920x1080"，字段不统一，统一归一化成高度 */
function heightOf(record: AnyRecord): number {
  const direct = Number(record.height ?? 0)
  if (direct > 0) return direct
  const fromResolution = Number(String(record.resolution ?? '').split('x')[1] ?? 0)
  if (fromResolution > 0) return fromResolution
  const match = /(\d{3,4})/.exec(String(record.quality ?? record.qualityLabel ?? ''))
  return match ? Number(match[1]) : 0
}

function sizeOf(value: unknown): number | undefined {
  const num = Number(value)
  return Number.isFinite(num) && num > 0 ? num : undefined
}

/** Piped API：/streams/<id> */
export function mapPipedStreams(data: AnyRecord, sourceUrl: string): ParseResult {
  const videoStreams: AnyRecord[] = Array.isArray(data.videoStreams) ? data.videoStreams : []
  const audioStreams: AnyRecord[] = Array.isArray(data.audioStreams) ? data.audioStreams : []
  const variants: MediaVariant[] = []

  const progressive = videoStreams.filter((stream) => !stream.videoOnly && stream.url)
  const videoOnly = videoStreams.filter((stream) => stream.videoOnly && stream.url)

  const byHeight = new Map<number, AnyRecord>()
  for (const stream of progressive) {
    const height = heightOf(stream)
    const current = byHeight.get(height)
    if (!current || Number(stream.bitrate ?? 0) > Number(current.bitrate ?? 0)) byHeight.set(height, stream)
  }
  for (const [height, stream] of [...byHeight.entries()].sort((a, b) => b[0] - a[0])) {
    variants.push({
      id: `p-${height}`,
      kind: 'video',
      label: `${qualityLabel(height)} 含音轨`,
      detail: stream.codec ? String(stream.codec) : undefined,
      ext: guessExt(stream.url, 'mp4'),
      size: sizeOf(stream.contentLength),
      url: stream.url,
    })
  }

  const maxProgressive = Math.max(0, ...byHeight.keys())
  const dashHeights = new Map<number, AnyRecord>()
  for (const stream of videoOnly) {
    const height = heightOf(stream)
    if (!height || height <= maxProgressive) continue
    const current = dashHeights.get(height)
    if (!current || Number(stream.bitrate ?? 0) > Number(current.bitrate ?? 0)) dashHeights.set(height, stream)
  }
  for (const [height, stream] of [...dashHeights.entries()].sort((a, b) => b[0] - a[0]).slice(0, 4)) {
    variants.push({
      id: `v-${height}`,
      kind: 'video',
      label: `${qualityLabel(height)} 视频轨`,
      detail: stream.codec ? String(stream.codec) : undefined,
      ext: guessExt(stream.url, 'mp4'),
      size: sizeOf(stream.contentLength),
      url: stream.url,
      needsMerge: true,
    })
  }

  if (dashHeights.size && audioStreams.length) {
    const best = audioStreams
      .filter((stream) => stream.url)
      .sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0))[0]
    if (best) {
      variants.push({
        id: 'audio',
        kind: 'audio',
        label: '音频轨',
        detail: best.codec ? String(best.codec) : undefined,
        ext: guessExt(best.url, 'm4a'),
        size: sizeOf(best.contentLength),
        url: best.url,
        needsMerge: true,
      })
    }
  }

  if (!variants.length) throw new ParseError('NOT_FOUND', 'Piped 实例没有返回可下载流')

  return {
    platform: 'youtube',
    id: String(data.videoId ?? ''),
    title: String(data.title ?? 'YouTube 视频'),
    cover: typeof data.thumbnailUrl === 'string' ? data.thumbnailUrl : undefined,
    author: { name: String(data.uploader ?? '未知作者'), avatar: data.uploaderAvatar },
    duration: Number(data.duration) > 0 ? Math.round(Number(data.duration)) : undefined,
    stats: [
      { label: '播放', value: String(data.views ?? '') },
      { label: '点赞', value: String(data.likes ?? '') },
    ].filter((stat) => stat.value && stat.value !== '0'),
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: dashHeights.size ? ['高清档位为分离流，需要 ffmpeg 合并'] : undefined,
  }
}

/** Invidious API：/api/v1/videos/<id> */
export function mapInvidiousVideo(data: AnyRecord, sourceUrl: string): ParseResult {
  const formatStreams: AnyRecord[] = Array.isArray(data.formatStreams) ? data.formatStreams : []
  const adaptive: AnyRecord[] = Array.isArray(data.adaptiveFormats) ? data.adaptiveFormats : []
  const variants: MediaVariant[] = []

  const byHeight = new Map<number, AnyRecord>()
  for (const stream of formatStreams) {
    if (!stream?.url) continue
    const height = heightOf(stream)
    const current = byHeight.get(height)
    if (!current || Number(stream.bitrate ?? 0) > Number(current.bitrate ?? 0)) byHeight.set(height, stream)
  }
  for (const [height, stream] of [...byHeight.entries()].sort((a, b) => b[0] - a[0])) {
    variants.push({
      id: `p-${stream.itag ?? height}`,
      kind: 'video',
      label: `${qualityLabel(height, stream.qualityLabel)} 含音轨`,
      detail: stream.container ? String(stream.container).toUpperCase() : undefined,
      ext: guessExt(stream.url, 'mp4'),
      size: sizeOf(stream.size),
      url: stream.url,
    })
  }

  const maxProgressive = Math.max(0, ...byHeight.keys())
  const dashHeights = new Map<number, AnyRecord>()
  for (const stream of adaptive) {
    if (!stream?.url || !/video\//.test(String(stream.type ?? ''))) continue
    const height = heightOf(stream)
    if (!height || height <= maxProgressive) continue
    const current = dashHeights.get(height)
    if (!current || Number(stream.bitrate ?? 0) > Number(current.bitrate ?? 0)) dashHeights.set(height, stream)
  }
  for (const [height, stream] of [...dashHeights.entries()].sort((a, b) => b[0] - a[0]).slice(0, 4)) {
    variants.push({
      id: `v-${stream.itag ?? height}`,
      kind: 'video',
      label: `${qualityLabel(height)} 视频轨`,
      detail: /webm/.test(String(stream.type)) ? 'WEBM' : 'MP4',
      ext: guessExt(stream.url, 'mp4'),
      size: sizeOf(stream.clen),
      url: stream.url,
      needsMerge: true,
    })
  }

  const audio = adaptive
    .filter((stream) => /audio\//.test(String(stream.type ?? '')) && stream.url)
    .sort((a, b) => Number(b.bitrate ?? 0) - Number(a.bitrate ?? 0))[0]
  if (dashHeights.size && audio) {
    variants.push({
      id: 'audio',
      kind: 'audio',
      label: '音频轨',
      detail: /mp4/.test(String(audio.type)) ? 'M4A' : 'WEBM',
      ext: guessExt(audio.url, 'm4a'),
      size: sizeOf(audio.clen),
      url: audio.url,
      needsMerge: true,
    })
  }

  if (!variants.length) throw new ParseError('NOT_FOUND', 'Invidious 实例没有返回可下载流')

  const thumb = Array.isArray(data.videoThumbnails) ? data.videoThumbnails[0]?.url : undefined
  const avatar = Array.isArray(data.authorThumbnails) ? data.authorThumbnails[0]?.url : undefined

  return {
    platform: 'youtube',
    id: String(data.videoId ?? ''),
    title: String(data.title ?? 'YouTube 视频'),
    cover: typeof thumb === 'string' ? (thumb.startsWith('//') ? `https:${thumb}` : thumb) : undefined,
    author: { name: String(data.author ?? '未知作者'), avatar: typeof avatar === 'string' ? avatar : undefined },
    duration: Number(data.lengthSeconds) > 0 ? Math.round(Number(data.lengthSeconds)) : undefined,
    stats: [
      { label: '播放', value: String(data.viewCount ?? '') },
      { label: '点赞', value: String(data.likeCount ?? '') },
    ].filter((stat) => stat.value && stat.value !== '0'),
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: dashHeights.size ? ['高清档位为分离流，需要 ffmpeg 合并'] : undefined,
  }
}

async function fromInstance(base: string, videoId: string, sourceUrl: string): Promise<ParseResult> {
  // Piped
  try {
    const data = await getJson<AnyRecord>(`${base}/streams/${videoId}`, { timeout: 6_000 })
    if (Array.isArray(data?.videoStreams) && data.videoStreams.length) {
      return mapPipedStreams(data, sourceUrl)
    }
  } catch {
    /* 试 Invidious */
  }
  // Invidious
  const data = await getJson<AnyRecord>(`${base}/api/v1/videos/${videoId}`, { timeout: 6_000 })
  return mapInvidiousVideo(data, sourceUrl)
}

/**
 * YouTube 解析：yt-dlp 为主，公共 Piped/Invidious 实例兜底。
 * 机房 IP 上 YouTube 常常直接弹「确认你不是机器人」，所以实例兜底是必要的。
 */
export async function parseYoutube(rawUrl: string): Promise<ParseResult> {
  let primaryError: ParseError | null = null

  try {
    const info = (await parseWithYtdlp(rawUrl, 'youtube')) as ParseResult
    return info
  } catch (error) {
    primaryError = error instanceof ParseError ? error : new ParseError('UPSTREAM', String(error))
  }

  const videoId = extractYoutubeId(rawUrl)
  if (videoId) {
    // 多个实例并发打，谁先回谁赢，避免串行等待把响应拖到十几秒
    const attempts = instances().map((base) =>
      fromInstance(base, videoId, rawUrl).then((result) => ({ base, result })),
    )
    try {
      const { base, result } = await Promise.any(attempts)
      result.notes = [...(result.notes ?? []), `yt-dlp 不可用，结果来自公共实例 ${new URL(base).host}`]
      return result
    } catch {
      /* 全部实例失败，抛出 yt-dlp 的原始错误更有参考价值 */
    }
  }

  throw primaryError
}

/** 给 /api/health 用 */
export { mapYtdlpInfo }
