import { NextResponse } from 'next/server'
import { parseUrl } from '@/lib/parsers'
import { ParseError, type ParseErrorCode } from '@/lib/types'
import { detectPlatform, extractUrl, platformMeta } from '@/lib/platform'
import { getCached, setCached } from '@/lib/cache'
import { rateLimit } from '@/lib/ratelimit'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const STATUS_MAP: Record<ParseErrorCode, number> = {
  INVALID_URL: 400,
  UNSUPPORTED: 422,
  RESOLVE_FAILED: 422,
  NOT_FOUND: 404,
  PROTECTED: 403,
  UPSTREAM: 502,
  TIMEOUT: 504,
  RATE_LIMITED: 429,
}

function clientKey(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')
  return (forwarded?.split(',')[0] ?? req.headers.get('x-real-ip') ?? 'local').trim()
}

async function handle(req: Request, rawInput: string | null) {
  if (!rawInput) {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_URL', message: '请提交 url 参数' } },
      { status: 400 },
    )
  }

  const limit = rateLimit(`parse:${clientKey(req)}`, 20, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      {
        ok: false,
        error: { code: 'RATE_LIMITED', message: `请求太频繁，${limit.retryAfter} 秒后再试` },
      },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfter) } },
    )
  }

  const url = extractUrl(rawInput)
  const cacheKey = url ?? rawInput
  const cached = url ? getCached(`${detectPlatform(url)}:${url}`) : null
  if (cached) {
    return NextResponse.json({ ok: true, cached: true, data: cached })
  }

  try {
    const data = await parseUrl(rawInput)
    if (url) setCached(`${data.platform}:${url}`, data)
    return NextResponse.json({ ok: true, cached: false, data })
  } catch (error) {
    const normalized =
      error instanceof ParseError
        ? error
        : new ParseError('UPSTREAM', '解析服务异常，请稍后重试', String(error))
    return NextResponse.json(
      {
        ok: false,
        error: {
          code: normalized.code,
          message: normalized.message,
          detail: process.env.NODE_ENV === 'production' ? undefined : normalized.detail,
        },
      },
      { status: STATUS_MAP[normalized.code] ?? 500 },
    )
  }
}

export async function POST(req: Request) {
  let body: { url?: string } = {}
  try {
    body = (await req.json()) as { url?: string }
  } catch {
    return NextResponse.json(
      { ok: false, error: { code: 'INVALID_URL', message: '请求体必须是 JSON，例如 {"url":"..."}' } },
      { status: 400 },
    )
  }
  return handle(req, body.url ?? null)
}

/** 方便 curl / 分享按钮直接调用 */
export async function GET(req: Request) {
  const { searchParams } = new URL(req.url)
  return handle(req, searchParams.get('url'))
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    },
  })
}
