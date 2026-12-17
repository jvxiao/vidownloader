import { detectPlatform, platformMeta } from './platform'
import type { MediaVariant, ParseResult } from './types'

/**
 * 第三方聚合解析兜底。
 * 这类服务在站群项目里很常见（付费 API），把地址从环境变量里配置，
 * 代码只依赖下面这一种返回结构，方便随时替换供应商：
 *
 * { code: 0, data: { title, cover, author, duration, url | variants: [{label, url, quality}] } }
 */
export async function parseWithThirdParty(url: string): Promise<ParseResult | null> {
  const endpoint = process.env.PARSE_API_URL?.trim()
  if (!endpoint) return null

  const target = endpoint.includes('{url}') ? endpoint.replace('{url}', encodeURIComponent(url)) : endpoint
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (process.env.PARSE_API_KEY) headers.Authorization = `Bearer ${process.env.PARSE_API_KEY}`

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 10_000)
  try {
    const res = await fetch(target, {
      method: endpoint.includes('{url}') ? 'GET' : 'POST',
      headers,
      body: endpoint.includes('{url}') ? undefined : JSON.stringify({ url }),
      signal: controller.signal,
      cache: 'no-store',
    })
    if (!res.ok) return null
    const payload = (await res.json()) as Record<string, any>
    if (payload.code !== 0 && payload.status !== 0 && payload.success !== true) return null

    const data = payload.data ?? payload.result ?? {}
    const platform = detectPlatform(url)
    const meta = platformMeta(platform)

    const rawVariants: any[] = Array.isArray(data.variants) ? data.variants : []
    const variants: MediaVariant[] = rawVariants
      .filter((item) => typeof item?.url === 'string')
      .map((item, index) => ({
        id: `tp-${index}`,
        kind: 'video',
        label: String(item.label ?? item.quality ?? meta.name),
        ext: 'mp4',
        url: item.url as string,
      }))

    if (!variants.length && typeof data.url === 'string') {
      variants.push({ id: 'tp-0', kind: 'video', label: '默认画质', ext: 'mp4', url: data.url })
    }
    if (!variants.length) return null

    return {
      platform,
      id: String(data.id ?? ''),
      title: String(data.title ?? `${meta.name}视频`),
      cover: typeof data.cover === 'string' ? data.cover : undefined,
      author: data.author
        ? typeof data.author === 'string'
          ? { name: data.author }
          : { name: String(data.author.name ?? '未知作者'), avatar: data.author.avatar }
        : undefined,
      duration: typeof data.duration === 'number' ? data.duration : undefined,
      images: Array.isArray(data.images) ? data.images : undefined,
      variants,
      sourceUrl: url,
      parsedAt: new Date().toISOString(),
    }
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}
