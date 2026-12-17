import { UA, ensureProtocol, getText, readMeta } from '../http'
import { ParseError, type ParseResult } from '../types'
import { guessExt } from './shared'

type AnyRecord = Record<string, any>

/** 从页面 HTML 里找 <video src> 或 JSON-LD 里的 contentUrl */
function findInlineVideo(html: string): string | undefined {
  const sources = [
    /<video[^>]+src=["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/i,
    /<source[^>]+src=["']([^"']+\.(?:mp4|m3u8|webm)[^"']*)["']/i,
    /"contentUrl"\s*:\s*"([^"]+\.(?:mp4|m3u8|webm)[^"]*)"/i,
    /"playAddr"\s*:\s*"([^"]+)"/i,
  ]
  for (const pattern of sources) {
    const match = pattern.exec(html)
    if (match?.[1]) return ensureProtocol(match[1].replace(/\\\//g, '/'))
  }
  return undefined
}

/** 未知站点兜底：读 og 标签，能拿到什么给什么 */
export async function parseGeneric(rawUrl: string): Promise<ParseResult> {
  const html = await getText(rawUrl, {
    headers: { 'User-Agent': UA.desktop, Accept: 'text/html,application/xhtml+xml' },
    timeout: 15_000,
  })

  const video =
    ensureProtocol(readMeta(html, 'og:video:secure_url')) ??
    ensureProtocol(readMeta(html, 'og:video:url')) ??
    ensureProtocol(readMeta(html, 'og:video')) ??
    ensureProtocol(readMeta(html, 'twitter:player:stream')) ??
    findInlineVideo(html)

  const image = ensureProtocol(readMeta(html, 'og:image'))
  const title = readMeta(html, 'og:title') ?? readMeta(html, 'twitter:title') ?? new URL(rawUrl).hostname

  if (!video) {
    throw new ParseError(
      'UNSUPPORTED',
      '这个站点没有公开的视频直链信息，暂不支持解析',
      rawUrl,
    )
  }

  return {
    platform: 'generic',
    id: new URL(rawUrl).pathname.replace(/[^\w-]/g, '').slice(-24) || 'generic',
    title,
    cover: image,
    variants: [
      {
        id: 'og',
        kind: 'video',
        label: '页面默认画质',
        ext: guessExt(video),
        url: video,
      },
    ],
    sourceUrl: rawUrl,
    parsedAt: new Date().toISOString(),
    notes: ['通用模式只能读取页面声明的视频地址，清晰度不可选'],
  } satisfies ParseResult
}
