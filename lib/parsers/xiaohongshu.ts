import { UA, ensureProtocol, extractJsonAfter, findDeep, getText, readMeta, request } from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, guessExt, msToSeconds } from './shared'

type AnyRecord = Record<string, any>

const NOTE_ID_PATTERN = /(?:explore|discovery\/item|note)\/([0-9a-f]{16,32})/i

/** 小红书的 __INITIAL_STATE__ 里带裸 undefined，直接 JSON.parse 会失败 */
function parseLooseJson(text: string): unknown | null {
  try {
    return JSON.parse(text)
  } catch {
    try {
      return JSON.parse(text.replace(/([:\[,]\s*)undefined(\s*[,}\]])/g, '$1null$2'))
    } catch {
      return null
    }
  }
}

function pickUrl(item: AnyRecord | undefined): string | undefined {
  if (!item) return undefined
  const direct =
    item.urlDefault ?? item.url ?? item.masterUrl ?? item.master_url ?? item.urlPre ?? item.originUrl
  if (typeof direct === 'string' && direct.startsWith('http')) return direct
  const list = item.infoList ?? item.info_list
  if (Array.isArray(list)) {
    const hit = list.find((entry: AnyRecord) => typeof entry?.url === 'string')
    if (hit) return hit.url
  }
  return undefined
}

export function mapXiaohongshuNote(note: AnyRecord, sourceUrl: string): ParseResult {
  const id = String(note.noteId ?? note.id ?? '')
  const variants: MediaVariant[] = []
  const images: string[] = []

  const imageList: AnyRecord[] = Array.isArray(note.imageList) ? note.imageList : []
  for (const image of imageList) {
    const url = pickUrl(image)
    if (url) images.push(url)
  }

  const streams = note.video?.media?.stream ?? {}
  const candidates: Array<[string, AnyRecord[]]> = [
    ['h264', Array.isArray(streams.h264) ? streams.h264 : []],
    ['h265', Array.isArray(streams.h265) ? streams.h265 : []],
    ['av1', Array.isArray(streams.av1) ? streams.av1 : []],
  ]
  for (const [codec, list] of candidates) {
    list.forEach((stream, index) => {
      const url = pickUrl(stream)
      if (!url) return
      const height = Number(stream.height ?? 0) || undefined
      variants.push({
        id: `${codec}-${index}`,
        kind: 'video',
        label: height ? `${height}P ${codec.toUpperCase()} 无水印` : `${codec.toUpperCase()} 无水印`,
        detail: stream.videoCodec ? String(stream.videoCodec) : codec,
        ext: guessExt(url, 'mp4'),
        url,
      })
    })
  }

  if (!variants.length && images.length) {
    images.forEach((url, index) => {
      variants.push({
        id: `img-${index}`,
        kind: 'image',
        label: `图片 ${index + 1}`,
        ext: guessExt(url, 'jpg'),
        url,
      })
    })
  }

  if (!variants.length) throw new ParseError('NOT_FOUND', '小红书笔记里没有找到可下载的媒体')

  return {
    platform: 'xiaohongshu',
    id,
    title: String(note.title || note.desc || '').trim().slice(0, 120) || `小红书笔记 ${id}`,
    cover: pickUrl(note.imageList?.[0]) ?? note.video?.image?.thumbnailUrl,
    author: {
      name: String(note.user?.nickname ?? note.user?.nickName ?? '未知作者'),
      avatar: note.user?.avatar,
      uid: note.user?.userId ? String(note.user.userId) : undefined,
    },
    duration: note.video?.capa?.duration ? msToSeconds(note.video.capa.duration) : undefined,
    images: images.length ? images : undefined,
    stats: note.interactInfo?.likedCount
      ? [{ label: '点赞', value: String(note.interactInfo.likedCount) }]
      : undefined,
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: images.length ? ['图文笔记，已提取原图'] : undefined,
  }
}

export async function parseXiaohongshu(rawUrl: string): Promise<ParseResult> {
  let target = rawUrl
  if (/xhslink\.com/i.test(rawUrl)) {
    const res = await request(rawUrl, { headers: { 'User-Agent': UA.mobile }, timeout: 10_000 })
    target = res.url || rawUrl
  }

  const cookie = process.env.XHS_COOKIE?.trim()
  const html = await getText(target, {
    headers: {
      'User-Agent': UA.desktop,
      Referer: 'https://www.xiaohongshu.com/',
      ...(cookie ? { Cookie: cookie } : {}),
    },
  })

  const stateIndex = html.indexOf('__INITIAL_STATE__')
  if (stateIndex !== -1) {
    const start = html.indexOf('{', stateIndex)
    const end = html.lastIndexOf('</script>')
    if (start !== -1) {
      const slice = html.slice(start, end === -1 ? undefined : end).trim().replace(/;?\s*$/, '')
      const state = parseLooseJson(slice)
      const note = findDeep<AnyRecord>(state, (node) => {
        if (!node || typeof node !== 'object') return false
        const record = node as AnyRecord
        return Boolean(record.noteId && (record.imageList || record.video))
      })
      if (note) return mapXiaohongshuNote(note, rawUrl)
    }
  }

  const ogVideo = ensureProtocol(readMeta(html, 'og:video'))
  if (ogVideo) {
    return {
      platform: 'xiaohongshu',
      id: NOTE_ID_PATTERN.exec(target)?.[1] ?? '',
      title: readMeta(html, 'og:title') ?? '小红书视频',
      cover: ensureProtocol(readMeta(html, 'og:image')),
      variants: [{ id: 'og', kind: 'video', label: '页面默认画质', ext: guessExt(ogVideo), url: ogVideo }],
      sourceUrl: rawUrl,
      parsedAt: new Date().toISOString(),
      notes: ['小红书未提供完整清晰度列表，可在配置 XHS_COOKIE 后重试'],
    }
  }

  throw new ParseError(
    'PROTECTED',
    '小红书笔记需要登录态，请配置 XHS_COOKIE 后重试',
  )
}
