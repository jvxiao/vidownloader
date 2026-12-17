import { UA, getJson, request } from '../http'
import { ParseError, type MediaVariant, type ParseResult } from '../types'
import { dedupeVariants, qualityLabel } from './shared'

type AnyRecord = Record<string, any>

const QUALITY_NAMES: Record<number, string> = {
  127: '8K',
  126: '杜比视界',
  125: 'HDR',
  120: '4K',
  116: '1080P60',
  112: '1080P+',
  80: '1080P',
  74: '720P60',
  64: '720P',
  32: '480P',
  16: '360P',
  6: '240P',
}

/**
 * B 站 WAF 会拦截「没有设备指纹」的请求（表现为 412 或 code=-352）。
 * 这里调官方 spi 接口领一个匿名 buvid3/buvid4，不需要登录即可通过。
 */
let deviceCookie: { value: string; expires: number } | null = null

async function getDeviceCookie(force = false): Promise<string> {
  if (!force && deviceCookie && deviceCookie.expires > Date.now()) return deviceCookie.value
  try {
    const res = await getJson<AnyRecord>('https://api.bilibili.com/x/frontend/finger/spi', {
      headers: { 'User-Agent': UA.desktop, Referer: 'https://www.bilibili.com/' },
      timeout: 6_000,
    })
    if (res?.code === 0 && res.data?.b_3) {
      const nut = Math.floor(Date.now() / 1000)
      const value = `buvid3=${res.data.b_3}; buvid4=${res.data.b_4 ?? ''}; b_nut=${nut}`
      deviceCookie = { value, expires: Date.now() + 6 * 60 * 60 * 1000 }
      return value
    }
  } catch {
    /* 领不到就退回无 Cookie，接口仍然可能放行；下次请求再试一次 */
  }
  return deviceCookie?.value ?? ''
}

async function apiHeaders(forceRefreshCookie = false): Promise<Record<string, string>> {
  const parts = [process.env.BILIBILI_COOKIE?.trim(), await getDeviceCookie(forceRefreshCookie)].filter(Boolean)
  const headers: Record<string, string> = {
    'User-Agent': UA.desktop,
    Referer: 'https://www.bilibili.com/',
    Origin: 'https://www.bilibili.com',
  }
  if (parts.length) headers.Cookie = parts.join('; ')
  return headers
}

/** 412 / -352 时换一次设备指纹重试，机房 IP 上这一步很关键 */
async function fetchViewWithRetry(url: string, attempt = 0): Promise<AnyRecord> {
  try {
    const json = await getJson<AnyRecord>(url, { headers: await apiHeaders(attempt > 0) })
    if ((json.code === -352 || json.code === -403) && attempt === 0) {
      return fetchViewWithRetry(url, 1)
    }
    return json
  } catch (error) {
    const message = error instanceof Error ? error.message : ''
    if (attempt === 0 && /412|403|超时/.test(message)) {
      return fetchViewWithRetry(url, 1)
    }
    throw error
  }
}

export interface BilibiliTarget {
  bvid?: string
  aid?: string
  page: number
}

export function parseBilibiliTarget(url: string): BilibiliTarget | null {
  const bvid = /\b(BV[0-9A-Za-z]{10})\b/.exec(url)?.[1]
  const aid = /\bav(\d{1,12})\b/i.exec(url)?.[1] ?? /[?&]aid=(\d{1,12})/.exec(url)?.[1]
  if (!bvid && !aid) return null
  const page = Number(/[?&]p=(\d{1,4})/.exec(url)?.[1] ?? '1')
  return { bvid, aid, page: page > 0 ? page : 1 }
}

export async function resolveBilibiliUrl(rawUrl: string): Promise<string> {
  if (parseBilibiliTarget(rawUrl)) return rawUrl
  if (!/b23\.tv|bili2233/i.test(rawUrl)) return rawUrl

  const res = await request(rawUrl, { headers: await apiHeaders(), timeout: 10_000 })
  const finalUrl = res.url || rawUrl
  if (parseBilibiliTarget(finalUrl)) return finalUrl

  const html = await res.text().catch(() => '')
  const fromBody = /\b(BV[0-9A-Za-z]{10})\b/.exec(html)
  if (fromBody) return `https://www.bilibili.com/video/${fromBody[1]}`
  throw new ParseError('RESOLVE_FAILED', 'b23.tv 短链还原失败', rawUrl)
}

export function mapBilibiliView(view: AnyRecord, dash: AnyRecord | null, target: BilibiliTarget, sourceUrl: string): ParseResult {
  const data = view.data
  const pages: AnyRecord[] = Array.isArray(data.pages) ? data.pages : []
  const current = pages[target.page - 1] ?? pages[0]
  const variants: MediaVariant[] = []
  const notes: string[] = []

  const videoStreams: AnyRecord[] = Array.isArray(dash?.video) ? dash.video : []
  const audioStreams: AnyRecord[] = Array.isArray(dash?.audio) ? dash.audio : []

  if (videoStreams.length) {
    // 同一清晰度可能有 AVC/HEVC/AV1 多个编码，优先 H.264（兼容性最好）
    const byQuality = new Map<number, AnyRecord>()
    for (const stream of videoStreams) {
      const id = Number(stream.id)
      const existing = byQuality.get(id)
      // 已有 7（AVC）就保留，否则允许后来的 AVC 覆盖 HEVC/AV1
      if (!existing || (Number(existing.codecid) !== 7 && Number(stream.codecid) === 7)) {
        byQuality.set(id, stream)
      }
    }
    const ordered = [...byQuality.values()].sort((a, b) => Number(b.id) - Number(a.id))
    for (const stream of ordered) {
      const url: string | undefined = stream.baseUrl ?? stream.base_url
      if (!url) continue
      const qualityId = Number(stream.id)
      variants.push({
        id: `v-${qualityId}`,
        kind: 'video',
        label: `${QUALITY_NAMES[qualityId] ?? qualityLabel(stream.height)} 视频轨`,
        detail: `${stream.width}×${stream.height} · ${Math.round(Number(stream.bandwidth ?? 0) / 1000)}kbps`,
        ext: 'm4s',
        size: stream.size,
        url,
        needsMerge: true,
      })
    }

    const bestAudio = audioStreams.slice().sort((a, b) => Number(b.bandwidth ?? 0) - Number(a.bandwidth ?? 0))[0]
    if (bestAudio) {
      const url = bestAudio.baseUrl ?? bestAudio.base_url
      if (url) {
        variants.push({
          id: 'audio',
          kind: 'audio',
          label: '音频轨',
          detail: `${Math.round(Number(bestAudio.bandwidth ?? 0) / 1000)}kbps`,
          ext: 'm4s',
          size: bestAudio.size,
          url,
          needsMerge: true,
        })
      }
    }
    notes.push('B 站高清为 DASH 音视频分离流，下载后需用 ffmpeg 合并成一个 mp4')
  }

  // 部分视频（番剧/低清晰度）返回整段 mp4
  const durl: AnyRecord[] = Array.isArray(dash?.durl) ? dash.durl : []
  const actualQuality = Number((dash as AnyRecord)?.quality ?? 0)
  const actualLabel = QUALITY_NAMES[actualQuality] ?? ''
  durl.forEach((segment, index) => {
    if (!segment?.url) return
    variants.push({
      id: `durl-${index}`,
      kind: 'video',
      label: durl.length > 1 ? `${actualLabel} 整段 MP4（分段 ${index + 1}）` : `${actualLabel} 整段 MP4`.trim(),
      detail: '含音轨，可直接播放',
      ext: 'mp4',
      size: segment.size,
      url: segment.url,
    })
  })

  if (!variants.length) {
    throw new ParseError('PROTECTED', 'B 站没有返回可下载地址，可能是大会员专享或需要登录 Cookie')
  }

  if (!videoStreams.length && durl.length && !process.env.BILIBILI_COOKIE?.trim()) {
    notes.push(
      `当前未配置 BILIBILI_COOKIE，单文件最高 ${actualLabel || '480P'}；配置登录 Cookie 后可解析 1080P 及以上`,
    )
  }

  return {
    platform: 'bilibili',
    id: data.bvid ?? target.bvid ?? String(data.aid ?? target.aid ?? ''),
    title: pages.length > 1 && current ? `${data.title} · P${target.page} ${current.part ?? ''}`.trim() : String(data.title ?? ''),
    cover: data.pic?.startsWith('//') ? `https:${data.pic}` : data.pic,
    author: {
      name: String(data.owner?.name ?? '未知 UP 主'),
      avatar: data.owner?.face?.startsWith('//') ? `https:${data.owner.face}` : data.owner?.face,
      uid: data.owner?.mid ? String(data.owner.mid) : undefined,
    },
    duration: Number(current?.duration ?? data.duration ?? 0) || undefined,
    stats: [
      { label: '播放', value: String(data.stat?.view ?? 0) },
      { label: '弹幕', value: String(data.stat?.danmaku ?? 0) },
      { label: '点赞', value: String(data.stat?.like ?? 0) },
    ].filter((stat) => Number(stat.value) > 0),
    variants: dedupeVariants(variants),
    sourceUrl,
    parsedAt: new Date().toISOString(),
    notes,
  }
}

export async function parseBilibili(rawUrl: string): Promise<ParseResult> {
  const resolved = await resolveBilibiliUrl(rawUrl)
  const target = parseBilibiliTarget(resolved)
  if (!target) throw new ParseError('INVALID_URL', '链接里没有 BV 号或 av 号')

  const idQuery = target.bvid ? `bvid=${target.bvid}` : `aid=${target.aid}`
  const view = await fetchViewWithRetry(`https://api.bilibili.com/x/web-interface/view?${idQuery}`)

  if (view.code !== 0) {
    const hint =
      view.code === -352 || view.code === -403
        ? '被 B 站风控拦截，配置 BILIBILI_COOKIE 或改用其他网络出口可解'
        : '视频可能已删除、仅自己可见或需要登录'
    throw new ParseError(
      view.code === -404 ? 'NOT_FOUND' : view.code === -352 ? 'PROTECTED' : 'UPSTREAM',
      `B 站接口返回：${view.message ?? '未知错误'}（${hint}）`,
      `code=${view.code}`,
    )
  }

  const pages: AnyRecord[] = Array.isArray(view.data?.pages) ? view.data.pages : []
  const current = pages[target.page - 1] ?? pages[0]
  const cid = current?.cid
  if (!cid) throw new ParseError('NOT_FOUND', '没有取到视频分 P 信息')

  const headers = await apiHeaders()
  // DASH 地址（清晰度全，但音视频分离）；只有登录态才拿得到 720P 以上
  const dashApi = `https://api.bilibili.com/x/player/playurl?${idQuery}&cid=${cid}&qn=127&fnval=4048&fourk=1`
  // 单文件 mp4（免合并，未登录时最高 480P）
  const mp4Api = `https://api.bilibili.com/x/player/playurl?${idQuery}&cid=${cid}&qn=64&fnval=0&platform=html5&high_quality=1`

  let payload: AnyRecord | null = null

  if (process.env.BILIBILI_COOKIE?.trim()) {
    const dashRes = await getJson<AnyRecord>(dashApi, { headers }).catch(() => null)
    if (dashRes?.code === 0 && dashRes.data?.dash?.video?.length) payload = dashRes.data
  }

  if (!payload) {
    const mp4Res = await getJson<AnyRecord>(mp4Api, { headers }).catch(() => null)
    if (mp4Res?.code === 0 && (mp4Res.data?.durl?.length || mp4Res.data?.dash)) payload = mp4Res.data
  }

  if (!payload) {
    // 最后再试一次 DASH，某些稿件只提供分离流
    const dashRes = await getJson<AnyRecord>(dashApi, { headers }).catch(() => null)
    if (dashRes?.code === 0) payload = dashRes.data
  }

  if (!payload) {
    throw new ParseError(
      'PROTECTED',
      'B 站没有返回播放地址，可能是付费/大会员专享内容，或当前出口 IP 被风控',
    )
  }

  return mapBilibiliView(view, payload, target, rawUrl)
}
