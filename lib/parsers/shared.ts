import type { MediaVariant } from '../types'

/** URL 推断扩展名，取不到就按 video/mp4 */
export function guessExt(url: string, fallback = 'mp4'): string {
  try {
    const { pathname } = new URL(url)
    const match = /\.([a-z0-9]{2,5})$/i.exec(pathname)
    if (match) {
      const ext = match[1].toLowerCase()
      if (['mp4', 'm4v', 'm4s', 'mov', 'webm', 'flv', 'm3u8', 'mp3', 'm4a', 'aac', 'jpg', 'jpeg', 'png', 'webp', 'heic'].includes(ext)) {
        return ext === 'jpeg' ? 'jpg' : ext
      }
    }
  } catch {
    /* 忽略非法 URL，走 fallback */
  }
  return fallback
}

/** 同一个视频的多个清晰度可能指向同一地址，按 url 去重并保留首个标签 */
export function dedupeVariants(variants: MediaVariant[]): MediaVariant[] {
  const seen = new Set<string>()
  const out: MediaVariant[] = []
  for (const variant of variants) {
    if (!variant.url || seen.has(variant.url)) continue
    seen.add(variant.url)
    out.push(variant)
  }
  return out
}

/** 分辨率标签：优先用真实宽高，其次用平台给的档位名 */
export function qualityLabel(height?: number, gearName?: string): string {
  if (height && height >= 200) {
    if (height >= 2000) return '4K'
    if (height >= 1440) return '2K'
    if (height >= 1080) return '1080P'
    if (height >= 720) return '720P'
    if (height >= 540) return '540P'
    if (height >= 480) return '480P'
    return '360P'
  }
  if (gearName) {
    const match = /(\d{3,4})/.exec(gearName)
    if (match) return `${match[1]}P`
    if (/4k|uhd/i.test(gearName)) return '4K'
    if (/hd/i.test(gearName)) return '高清'
  }
  return '默认画质'
}

/** 快手/抖音的时间单位不统一，统一按毫秒转秒 */
export function msToSeconds(ms?: number): number | undefined {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return undefined
  if (ms > 1000) return Math.round(ms / 1000)
  return Math.round(ms)
}
