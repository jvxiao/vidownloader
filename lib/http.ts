import { ParseError } from './types'

export const UA = {
  mobile:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Mobile/15E148 Safari/604.1',
  desktop:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
} as const

interface RequestOptions {
  headers?: Record<string, string>
  method?: string
  body?: string
  redirect?: RequestRedirect
  timeout?: number
}

/** 带超时的 fetch：所有解析器都走这里，避免某个平台卡住整个请求 */
export async function request(url: string, options: RequestOptions = {}): Promise<Response> {
  const { timeout = 12_000, ...init } = options
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, {
      ...init,
      redirect: init.redirect ?? 'follow',
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
        ...init.headers,
      },
    })
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new ParseError('TIMEOUT', '请求平台超时，请稍后重试', url)
    }
    throw new ParseError('UPSTREAM', '无法连接平台服务，请检查网络或稍后重试', String(error))
  } finally {
    clearTimeout(timer)
  }
}

export async function getText(url: string, options: RequestOptions = {}): Promise<string> {
  const res = await request(url, options)
  if (!res.ok) {
    throw new ParseError('UPSTREAM', `平台返回 ${res.status}，可能触发了风控`, url)
  }
  return res.text()
}

export async function getJson<T = unknown>(url: string, options: RequestOptions = {}): Promise<T> {
  const text = await getText(url, options)
  try {
    return JSON.parse(text) as T
  } catch {
    throw new ParseError('UPSTREAM', '平台返回内容不是合法 JSON，可能被风控拦截', url)
  }
}

/** 跟随一次跳转，返回最终地址（短链还原用） */
export async function followRedirect(url: string, options: RequestOptions = {}): Promise<string> {
  const res = await request(url, options)
  return res.url || url
}

/**
 * 从 HTML 里按「标记 + 后面第一个 {」抓一段 JSON，用括号配对取完整对象。
 * 比正则可靠：字符串里出现花括号也不会截断。
 */
export function extractJsonAfter(html: string, marker: string): unknown | null {
  const markerIndex = html.indexOf(marker)
  if (markerIndex === -1) return null
  const start = html.indexOf('{', markerIndex + marker.length)
  if (start === -1) return null

  let depth = 0
  let inString = false
  let escaped = false

  for (let i = start; i < html.length; i += 1) {
    const char = html[i]
    if (inString) {
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') inString = false
      continue
    }
    if (char === '"') inString = true
    else if (char === '{') depth += 1
    else if (char === '}') {
      depth -= 1
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1))
        } catch {
          return null
        }
      }
    }
  }
  return null
}

/** 深度优先找第一个满足条件的值，用于结构经常变的平台 JSON */
export function findDeep<T>(
  root: unknown,
  predicate: (value: unknown) => boolean,
  maxDepth = 8,
): T | null {
  const queue: Array<{ node: unknown; depth: number }> = [{ node: root, depth: 0 }]
  while (queue.length) {
    const { node, depth } = queue.shift()!
    if (predicate(node)) return node as T
    if (depth >= maxDepth || node === null || typeof node !== 'object') continue
    for (const value of Object.values(node as Record<string, unknown>)) {
      if (value && typeof value === 'object') queue.push({ node: value, depth: depth + 1 })
    }
  }
  return null
}

/** 从 HTML 读取 <meta> 内容，通用兜底解析用 */
export function readMeta(html: string, key: string): string | undefined {
  const patterns = [
    new RegExp(`<meta[^>]+(?:property|name)=["']${key}["'][^>]*content=["']([^"']+)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["']${key}["']`, 'i'),
  ]
  for (const pattern of patterns) {
    const match = pattern.exec(html)
    if (match?.[1]) return decodeHtmlEntities(match[1])
  }
  return undefined
}

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCharCode(Number(code)))
}

/** 给第三方地址补协议头 */
export function ensureProtocol(url: string | undefined): string | undefined {
  if (!url) return undefined
  if (url.startsWith('//')) return `https:${url}`
  if (url.startsWith('http')) return url
  return undefined
}

export function randomHex(length: number): string {
  const chars = '0123456789abcdef'
  let out = ''
  for (let i = 0; i < length; i += 1) out += chars[Math.floor(Math.random() * chars.length)]
  return out
}

export function firstString(list: unknown): string | undefined {
  if (Array.isArray(list)) {
    const hit = list.find((item) => typeof item === 'string' && item.length > 0)
    return hit as string | undefined
  }
  return typeof list === 'string' ? list : undefined
}
