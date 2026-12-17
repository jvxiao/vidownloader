import { NextResponse } from 'next/server'
import { PLATFORM_REFERER } from '@/lib/platform'
import type { Platform } from '@/lib/types'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** 允许代理的 CDN 域名，防止服务被当成任意反向代理（SSRF） */
const ALLOWED_HOSTS = [
  /(^|\.)douyinvod\.com$/i,
  /(^|\.)douyinpic\.com$/i,
  /(^|\.)douyinstatic\.com$/i,
  /(^|\.)snssdk\.com$/i,
  /(^|\.)amemv\.com$/i,
  /(^|\.)byteimg\.com$/i,
  /(^|\.)bytecdn\.cn$/i,
  /(^|\.)ixigua\.com$/i,
  /(^|\.)kwaicdn\.com$/i,
  /(^|\.)kspkg\.com$/i,
  /(^|\.)yximgs\.com$/i,
  /(^|\.)kuaishou\.com$/i,
  /(^|\.)bilivideo\.com$/i,
  /(^|\.)bilivideo\.cn$/i,
  /(^|\.)hdslb\.com$/i,
  /(^|\.)xhscdn\.com$/i,
  /(^|\.)sinaimg\.cn$/i,
  /(^|\.)weibocdn\.com$/i,
  /(^|\.)weibo\.com$/i,
  // 海外平台
  /(^|\.)googlevideo\.com$/i,
  /(^|\.)ytimg\.com$/i,
  /(^|\.)youtube\.com$/i,
  /(^|\.)fbcdn\.net$/i,
  /(^|\.)fbsbx\.com$/i,
  /(^|\.)cdninstagram\.com$/i,
  /(^|\.)twimg\.com$/i,
  /(^|\.)tiktokcdn\.com$/i,
  /(^|\.)tiktokcdn-us\.com$/i,
  /(^|\.)tiktokv\.com$/i,
  /(^|\.)ibytedtos\.com$/i,
  /(^|\.)vimeocdn\.com$/i,
  /(^|\.)akamaized\.net$/i,
]

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

function isPrivateHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname.endsWith('.local') || hostname.endsWith('.internal')) return true
  // 纯 IP 地址一律拒绝，避免打内网
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(hostname) || hostname.includes(':')) return true
  return false
}

function encodeRFC5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  const encoded = searchParams.get('u')
  const filename = searchParams.get('name') ?? 'video.mp4'
  const platform = (searchParams.get('p') ?? 'generic') as Platform

  if (!encoded) {
    return NextResponse.json({ error: '缺少 u 参数' }, { status: 400 })
  }

  let target: URL
  try {
    target = new URL(Buffer.from(encoded, 'base64url').toString('utf8'))
  } catch {
    return NextResponse.json({ error: 'u 参数不是合法的 base64 地址' }, { status: 400 })
  }

  if (!/^https?:$/.test(target.protocol) || isPrivateHost(target.hostname)) {
    return NextResponse.json({ error: '目标地址不被允许' }, { status: 403 })
  }

  const allowAny = process.env.ALLOW_ANY_HOST === 'true'
  if (!allowAny && !ALLOWED_HOSTS.some((pattern) => pattern.test(target.hostname))) {
    return NextResponse.json({ error: `域名 ${target.hostname} 不在代理白名单内` }, { status: 403 })
  }

  const range = req.headers.get('range')
  const upstream = await fetch(target, {
    headers: {
      'User-Agent': UA,
      Referer: PLATFORM_REFERER[platform] || target.origin,
      Accept: '*/*',
      ...(range ? { Range: range } : {}),
    },
    redirect: 'follow',
    cache: 'no-store',
  }).catch(() => null)

  if (!upstream || !upstream.body) {
    return NextResponse.json({ error: '上游资源不可访问（可能已过期）' }, { status: 502 })
  }
  if (!upstream.ok && upstream.status !== 206) {
    return NextResponse.json(
      { error: `上游返回 ${upstream.status}，链接可能已过期，请重新解析` },
      { status: upstream.status === 404 ? 404 : 502 },
    )
  }

  const headers = new Headers()
  const contentType = upstream.headers.get('content-type') ?? 'application/octet-stream'
  headers.set('Content-Type', contentType)
  headers.set('Cache-Control', 'no-store')
  headers.set(
    'Content-Disposition',
    `attachment; filename="${encodeRFC5987(filename).replace(/%20/g, '_')}"; filename*=UTF-8''${encodeRFC5987(filename)}`,
  )
  for (const key of ['content-length', 'content-range', 'accept-ranges', 'etag']) {
    const value = upstream.headers.get(key)
    if (value) headers.set(key, value)
  }

  return new Response(upstream.body, { status: upstream.status, headers })
}
