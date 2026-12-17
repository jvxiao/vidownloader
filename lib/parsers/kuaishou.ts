import {
  UA,
  extractJsonAfter,
  firstString,
  getText,
  randomHex,
  readMeta,
  request,
} from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, guessExt, msToSeconds, qualityLabel } from './shared'

type AnyRecord = Record<string, any>

const PHOTO_ID_PATTERN = /(?:short-video|photo|f|fw\/photo)\/([A-Za-z0-9_-]{6,})/

export async function resolveKuaishouUrl(rawUrl: string): Promise<string> {
  if (PHOTO_ID_PATTERN.test(rawUrl)) return rawUrl
  if (!/v\.kuaishou\.com|chenzhongtech|gifshow/i.test(rawUrl)) return rawUrl

  const res = await request(rawUrl, {
    headers: { 'User-Agent': UA.mobile },
    timeout: 10_000,
  })
  const finalUrl = res.url || rawUrl
  if (PHOTO_ID_PATTERN.test(finalUrl)) return finalUrl

  // 跳转到了网页版首页，说明短链失效或需要客户端唤起
  const html = await res.text().catch(() => '')
  const fromBody = PHOTO_ID_PATTERN.exec(html)
  if (fromBody) return `https://www.kuaishou.com/short-video/${fromBody[1]}`
  throw new ParseError('RESOLVE_FAILED', '快手短链还原失败，链接可能已过期', rawUrl)
}

/** 快手把数据塞在 window.__APOLLO_STATE__，有时是 JSON.parse("...") 的转义字符串 */
export function extractApolloState(html: string): AnyRecord | null {
  const markerIndex = html.indexOf('__APOLLO_STATE__')
  if (markerIndex === -1) return null
  const slice = html.slice(markerIndex)

  const parseCall = /JSON\.parse\(\s*("(?:[^"\\]|\\.)*")\s*\)/.exec(slice)
  if (parseCall?.[1]) {
    try {
      return JSON.parse(JSON.parse(parseCall[1])) as AnyRecord
    } catch {
      /* 继续尝试直接解析对象 */
    }
  }

  const direct = extractJsonAfter(html, '__APOLLO_STATE__')
  return (direct as AnyRecord) ?? null
}

function resolveRef(client: AnyRecord, value: unknown): AnyRecord | undefined {
  if (!value || typeof value !== 'object') return undefined
  const record = value as AnyRecord
  if (typeof record.$ref === 'string') {
    const target = client[record.$ref]
    return target && typeof target === 'object' ? (target as AnyRecord) : undefined
  }
  return record
}

export function pickKuaishouPhoto(state: AnyRecord, photoId?: string): { photo: AnyRecord; client: AnyRecord } {
  const clients = [state.defaultClient, state].filter(
    (client): client is AnyRecord => Boolean(client) && typeof client === 'object',
  )

  let fallback: { photo: AnyRecord; client: AnyRecord } | null = null

  for (const client of clients) {
    for (const [key, value] of Object.entries(client)) {
      if (!key.startsWith('VisionVideoDetailPhoto:') || !value || typeof value !== 'object') continue
      const photo = value as AnyRecord
      const keyId = key.split(':')[1]
      if (photoId && (keyId === photoId || photo.id === photoId)) {
        return { photo, client }
      }
      if (!fallback) fallback = { photo, client }
    }
  }

  if (fallback) return fallback
  throw new ParseError('NOT_FOUND', '快手页面里没找到视频数据，可能需要登录或作品已删除')
}

interface Representation {
  url?: string
  backupUrl?: string[]
  width?: number
  height?: number
  avgBitrate?: number
  qualityLabel?: string
  qualityOrdinal?: string
}

function parseManifest(manifest: unknown): Representation[] {
  if (!manifest) return []
  let parsed: AnyRecord | null = null
  if (typeof manifest === 'string') {
    try {
      parsed = JSON.parse(manifest) as AnyRecord
    } catch {
      return []
    }
  } else if (typeof manifest === 'object') {
    parsed = manifest as AnyRecord
  }
  if (!parsed) return []

  const sets = Array.isArray(parsed.adaptationSet) ? parsed.adaptationSet : []
  const out: Representation[] = []
  for (const set of sets) {
    const representations = Array.isArray(set?.representation) ? set.representation : []
    for (const item of representations) {
      if (item && typeof item.url === 'string') out.push(item as Representation)
    }
  }
  return out
}

export function mapKuaishouPhoto(photo: AnyRecord, client: AnyRecord, sourceUrl: string): ParseResult {
  const id = String(photo.id ?? photo.photoId ?? '')
  const variants: MediaVariant[] = []

  const representations = parseManifest(photo.manifest)
    .slice()
    .sort((a, b) => (b.height ?? 0) - (a.height ?? 0))

  representations.forEach((rep, index) => {
    const url = rep.url
    if (!url) return
    variants.push({
      id: `rep-${index}`,
      kind: 'video',
      label: `${qualityLabel(rep.height, rep.qualityLabel ?? rep.qualityOrdinal)} 无水印`,
      detail: rep.width && rep.height ? `${rep.width}×${rep.height}` : rep.qualityLabel,
      ext: guessExt(url, 'mp4'),
      size: rep.avgBitrate ? Math.round((rep.avgBitrate / 8) * (msToSeconds(photo.duration) ?? 0)) : undefined,
      url,
    })
  })

  const fallbackUrl = firstString([photo.photoUrl]) ?? photo.photoUrl
  if (fallbackUrl && typeof fallbackUrl === 'string') {
    const url = fallbackUrl.startsWith('//') ? `https:${fallbackUrl}` : fallbackUrl
    variants.push({
      id: 'photo-url',
      kind: 'video',
      label: '原始画质 无水印',
      detail: 'photoUrl',
      ext: guessExt(url, 'mp4'),
      url,
    })
  }

  const author = resolveRef(client, photo.author)
  const coverRaw: string | undefined =
    firstString([photo.coverUrl]) ?? firstString([photo.coverUrls]) ?? firstString(photo.cover?.urls)

  const notes: string[] = []
  if (!variants.length) throw new ParseError('NOT_FOUND', '快手视频没有可用的直链地址')

  return {
    platform: 'kuaishou',
    id,
    title: String(photo.caption ?? photo.title ?? '').trim() || `快手作品 ${id}`,
    cover: coverRaw?.startsWith('//') ? `https:${coverRaw}` : coverRaw,
    author: {
      name: String(author?.name ?? photo.userName ?? '未知作者'),
      avatar: firstString([author?.headUrl, photo.headUrl]),
      uid: author?.id ? String(author.id) : undefined,
    },
    duration: msToSeconds(photo.duration),
    stats: photo.viewCount
      ? [{ label: '播放', value: String(photo.viewCount) }]
      : undefined,
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: notes.length ? notes : undefined,
  }
}

export async function parseKuaishou(rawUrl: string): Promise<ParseResult> {
  const resolved = await resolveKuaishouUrl(rawUrl)
  const photoId = PHOTO_ID_PATTERN.exec(resolved)?.[1]

  const html = await getText(resolved, {
    headers: {
      'User-Agent': UA.desktop,
      Referer: 'https://www.kuaishou.com/',
      // 快手网页版没有 did 时会返回空壳页；有登录 Cookie 时优先用环境变量
      Cookie:
        process.env.KUAISHOU_COOKIE?.trim() ||
        `did=web_${randomHex(32)}; clientid=3; client_key=65890b29effe9edb`,
    },
  })

  const state = extractApolloState(html)
  if (state) {
    const { photo, client } = pickKuaishouPhoto(state, photoId)
    return mapKuaishouPhoto(photo, client, rawUrl)
  }

  // 兜底：直接用页面 og 信息
  const video = readMeta(html, 'og:video') ?? readMeta(html, 'og:video:url')
  if (video) {
    return {
      platform: 'kuaishou',
      id: photoId ?? '',
      title: readMeta(html, 'og:title') ?? '快手视频',
      cover: readMeta(html, 'og:image'),
      variants: [
        {
          id: 'og-video',
          kind: 'video',
          label: '页面默认画质',
          ext: guessExt(video, 'mp4'),
          url: video,
        },
      ],
      sourceUrl: rawUrl,
      parsedAt: new Date().toISOString(),
      notes: ['快手页面数据结构已变更，当前仅返回页面默认清晰度'],
    }
  }

  throw new ParseError(
    'PROTECTED',
    '快手页面没有返回视频数据，通常是触发了风控，请稍后重试或换用 App 分享链接',
  )
}
