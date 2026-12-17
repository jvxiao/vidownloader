import { UA, ensureProtocol, getJson, getText, readMeta, request } from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, guessExt, msToSeconds } from './shared'

type AnyRecord = Record<string, any>

/** t.cn / weibo.com/xxx/ID 里抠出 mid */
export async function resolveWeiboMid(rawUrl: string): Promise<string> {
  const inline = /\/(?:status|detail|tv\/show)\/([A-Za-z0-9]{6,20})/.exec(rawUrl)
  if (inline?.[1]) return inline[1]

  const res = await request(rawUrl, { headers: { 'User-Agent': UA.mobile }, timeout: 10_000 })
  const finalUrl = res.url || rawUrl
  const fromFinal = /\/(?:status|detail|tv\/show)\/([A-Za-z0-9]{6,20})/.exec(finalUrl)
  if (fromFinal?.[1]) return fromFinal[1]
  throw new ParseError('RESOLVE_FAILED', '没能从微博链接里解析出微博 ID')
}

export function mapWeiboStatus(status: AnyRecord, sourceUrl: string): ParseResult {
  const variants: MediaVariant[] = []
  const media = status.page_info?.media_info ?? {}

  const hd = media.stream_url_hd || media.stream_url
  const sd = media.stream_url
  if (hd) {
    variants.push({
      id: 'hd',
      kind: 'video',
      label: '高清',
      detail: media.format ?? undefined,
      ext: guessExt(hd, 'mp4'),
      url: hd,
    })
  }
  if (sd && sd !== hd) {
    variants.push({ id: 'sd', kind: 'video', label: '标清', ext: guessExt(sd, 'mp4'), url: sd })
  }

  const images: string[] = Array.isArray(status.pics)
    ? (status.pics
        .map((pic: AnyRecord) => pic?.large?.url ?? pic?.url)
        .filter((url: unknown): url is string => typeof url === 'string') as string[])
    : []

  if (!variants.length && images.length) {
    images.forEach((url, index) => {
      variants.push({ id: `img-${index}`, kind: 'image', label: `图片 ${index + 1}`, ext: guessExt(url, 'jpg'), url })
    })
  }

  if (!variants.length) throw new ParseError('NOT_FOUND', '这条微博里没有视频或图片')

  return {
    platform: 'weibo',
    id: String(status.id ?? status.mid ?? ''),
    title: String(status.text_raw ?? status.text ?? '').replace(/<[^>]+>/g, '').trim().slice(0, 120) || '微博视频',
    cover: ensureProtocol(status.page_info?.page_pic?.url) ?? images[0],
    author: {
      name: String(status.user?.screen_name ?? '未知作者'),
      avatar: status.user?.avatar_large,
      uid: status.user?.id ? String(status.user.id) : undefined,
    },
    duration: media.duration ? msToSeconds(media.duration) : undefined,
    images: images.length ? images : undefined,
    stats: status.reposts_count !== undefined
      ? [
          { label: '转发', value: String(status.reposts_count) },
          { label: '评论', value: String(status.comments_count ?? 0) },
          { label: '点赞', value: String(status.attitudes_count ?? 0) },
        ]
      : undefined,
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
  }
}

export async function parseWeibo(rawUrl: string): Promise<ParseResult> {
  const mid = await resolveWeiboMid(rawUrl)
  const cookie = process.env.WEIBO_COOKIE?.trim()

  try {
    const status = await getJson<AnyRecord>(`https://weibo.com/ajax/statuses/show?id=${mid}&locale=zh-CN`, {
      headers: {
        'User-Agent': UA.desktop,
        Referer: `https://weibo.com/detail/${mid}`,
        ...(cookie ? { Cookie: cookie } : {}),
      },
    })
    if (status && (status.text_raw || status.text)) return mapWeiboStatus(status, rawUrl)
  } catch {
    /* 走页面兜底 */
  }

  const html = await getText(rawUrl, { headers: { 'User-Agent': UA.desktop } })
  const ogVideo = ensureProtocol(readMeta(html, 'og:video'))
  if (ogVideo) {
    return {
      platform: 'weibo',
      id: mid,
      title: readMeta(html, 'og:title') ?? '微博视频',
      cover: ensureProtocol(readMeta(html, 'og:image')),
      variants: [{ id: 'og', kind: 'video', label: '页面默认画质', ext: guessExt(ogVideo), url: ogVideo }],
      sourceUrl: rawUrl,
      parsedAt: new Date().toISOString(),
    }
  }

  throw new ParseError('PROTECTED', '微博视频需要登录态，请配置 WEIBO_COOKIE 后重试')
}
