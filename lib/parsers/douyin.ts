import {
  UA,
  extractJsonAfter,
  findDeep,
  firstString,
  getJson,
  getText,
  request,
} from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, guessExt, msToSeconds, qualityLabel } from './shared'

type AnyRecord = Record<string, any>

const ID_PATTERN = /(?:video|note|slides|share\/video|share\/note)\/(\d{8,})/
const QUERY_ID_PATTERN = /[?&](?:modal_id|item_ids|vid|aweme_id)=(\d{8,})/

/** 从 URL 或短链里还原作品 ID */
export async function resolveDouyinId(rawUrl: string): Promise<string> {
  const direct = ID_PATTERN.exec(rawUrl) ?? QUERY_ID_PATTERN.exec(rawUrl)
  if (direct?.[1]) return direct[1]

  const res = await request(rawUrl, {
    headers: { 'User-Agent': UA.mobile },
    redirect: 'manual',
    timeout: 10_000,
  })
  const location = res.headers.get('location') ?? ''
  const fromLocation = ID_PATTERN.exec(location) ?? QUERY_ID_PATTERN.exec(location)
  if (fromLocation?.[1]) return fromLocation[1]

  // 有些短链会二次跳转，再跟一次完整请求
  const followed = await request(rawUrl, { headers: { 'User-Agent': UA.mobile } })
  const body = await followed.text().catch(() => '')
  const fromFinal = ID_PATTERN.exec(followed.url) ?? QUERY_ID_PATTERN.exec(followed.url) ?? ID_PATTERN.exec(body)
  if (fromFinal?.[1]) return fromFinal[1]

  throw new ParseError(
    'RESOLVE_FAILED',
    '没能从这个链接里找到作品 ID，请确认是单条视频的分享链接',
    rawUrl,
  )
}

function douyinHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'User-Agent': UA.mobile,
    Referer: 'https://www.douyin.com/',
  }
  const cookie = process.env.DOUYIN_COOKIE?.trim()
  if (cookie) headers.Cookie = cookie
  return headers
}

/** 抖音分享页把数据放在 window._ROUTER_DATA 里；部分内容已改为客户端渲染 */
async function fetchRouterData(awemeId: string): Promise<AnyRecord | null> {
  const candidates = [
    `https://www.iesdouyin.com/share/video/${awemeId}/`,
    `https://www.iesdouyin.com/share/note/${awemeId}/`,
  ]

  for (const url of candidates) {
    try {
      const html = await getText(url, { headers: douyinHeaders() })
      const data = extractJsonAfter(html, '_ROUTER_DATA')
      if (data) return data as AnyRecord
    } catch {
      /* 换下一种形态继续试 */
    }
  }
  return null
}

/** 旧版 iteminfo 接口，携带有效 Cookie（uifid）时仍然可用 */
async function fetchLegacyItem(awemeId: string): Promise<AnyRecord | null> {
  try {
    const payload = await getJson<AnyRecord>(
      `https://www.iesdouyin.com/web/api/v2/aweme/iteminfo/?item_ids=${awemeId}`,
      { headers: douyinHeaders() },
    )
    const list = payload?.item_list
    if (Array.isArray(list) && list.length > 0) return list[0] as AnyRecord
  } catch {
    /* 忽略，交给上层报错 */
  }
  return null
}

async function resolveItem(awemeId: string): Promise<AnyRecord> {
  const routerData = await fetchRouterData(awemeId)
  if (routerData) {
    const item = tryPickItem(routerData)
    if (item) return item
  }

  const legacy = await fetchLegacyItem(awemeId)
  if (legacy) return legacy

  throw new ParseError(
    'PROTECTED',
    '抖音已对当前网络启用签名校验，未取到作品数据。请在 .env 配置 DOUYIN_COOKIE（浏览器登录后复制整段 Cookie），或配置 PARSE_API_URL 走备用解析通道',
    awemeId,
  )
}

function tryPickItem(data: AnyRecord): AnyRecord | null {
  try {
    return pickItem(data)
  } catch {
    return null
  }
}

function pickItem(data: AnyRecord): AnyRecord {
  const item = findDeep<AnyRecord>(data, (node) => {
    if (!node || typeof node !== 'object') return false
    const list = (node as AnyRecord).item_list
    return Array.isArray(list) && list.length > 0 && typeof list[0] === 'object'
  })
  if (!item) {
    const single = findDeep<AnyRecord>(data, (node) => {
      if (!node || typeof node !== 'object') return false
      const record = node as AnyRecord
      return Boolean(record.aweme_id && (record.video || record.images))
    })
    if (single) return single
    throw new ParseError('NOT_FOUND', '作品数据为空，可能被平台风控或作品已下架')
  }
  return (item.item_list as AnyRecord[])[0]
}

function stripWatermark(url: string): string {
  return url.replace('/playwm/', '/play/').replace('playwm', 'play')
}

function playUrl(addr: AnyRecord | undefined): string | undefined {
  if (!addr) return undefined
  return firstString(addr.url_list) ?? (typeof addr.uri === 'string' ? addr.uri : undefined)
}

export function mapDouyinItem(item: AnyRecord, sourceUrl: string): ParseResult {
  const id = String(item.aweme_id ?? '')
  const video = (item.video ?? {}) as AnyRecord
  const images: string[] = Array.isArray(item.images)
    ? item.images.map((image: AnyRecord) => firstString(image?.url_list)).filter(Boolean) as string[]
    : []

  const variants: MediaVariant[] = []

  const bitRates: AnyRecord[] = Array.isArray(video.bit_rate) ? video.bit_rate : []
  bitRates.forEach((rate, index) => {
    const raw = playUrl(rate.play_addr)
    if (!raw) return
    const url = stripWatermark(raw)
    variants.push({
      id: `br-${index}`,
      kind: 'video',
      label: `${qualityLabel(rate.play_addr?.height ?? rate.height, rate.gear_name)} 无水印`,
      detail: rate.gear_name ? String(rate.gear_name) : undefined,
      ext: guessExt(url, 'mp4'),
      size: rate.play_addr?.data_size ?? rate.bit_rate,
      url,
    })
  })

  const primary = playUrl(video.play_addr) ?? playUrl(video.download_addr)
  if (primary) {
    const url = stripWatermark(primary)
    variants.push({
      id: 'primary',
      kind: 'video',
      label: '标清 无水印',
      detail: 'play_addr',
      ext: guessExt(url, 'mp4'),
      url,
    })
  }

  const cover =
    firstString(video.origin_cover?.url_list) ??
    firstString(video.cover?.url_list) ??
    firstString(video.dynamic_cover?.url_list)

  const author = (item.author ?? {}) as AnyRecord
  const stats = [
    { key: 'digg_count', label: '点赞' },
    { key: 'comment_count', label: '评论' },
    { key: 'share_count', label: '分享' },
    { key: 'collect_count', label: '收藏' },
  ]
    .map(({ key, label }) => ({ label, value: item.statistics?.[key] }))
    .filter((stat) => Number(stat.value) > 0)
    .map((stat) => ({ label: stat.label, value: String(stat.value) }))

  const notes: string[] = []
  if (images.length) notes.push(`这是一条图文作品，共 ${images.length} 张图`)
  if (!variants.length && !images.length) {
    throw new ParseError('NOT_FOUND', '抖音作品没有可下载的媒体地址')
  }

  return {
    platform: 'douyin',
    id,
    title: String(item.desc ?? '').trim() || `抖音作品 ${id}`,
    cover,
    author: {
      name: String(author.nickname ?? '未知作者'),
      avatar: firstString(author.avatar_thumb?.url_list) ?? firstString(author.avatar_medium?.url_list),
      uid: author.uid ? String(author.uid) : undefined,
    },
    duration: msToSeconds(video.duration),
    images: images.length ? images : undefined,
    stats: stats.length ? stats : undefined,
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes: notes.length ? notes : undefined,
  }
}

export async function parseDouyin(rawUrl: string): Promise<ParseResult> {
  const awemeId = await resolveDouyinId(rawUrl)
  const item = await resolveItem(awemeId)
  return mapDouyinItem(item, rawUrl)
}
