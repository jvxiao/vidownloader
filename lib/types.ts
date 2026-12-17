/**
 * 统一的解析结果数据结构。
 * 所有平台的解析器都必须归一化成这里的形状，前端只认这一套字段。
 */

export type Platform =
  | 'douyin'
  | 'kuaishou'
  | 'bilibili'
  | 'xiaohongshu'
  | 'weibo'
  | 'youtube'
  | 'facebook'
  | 'instagram'
  | 'twitter'
  | 'tiktok'
  | 'vimeo'
  | 'generic'

export type VariantKind = 'video' | 'audio' | 'image'

export interface MediaVariant {
  /** 稳定标识，同一视频内唯一 */
  id: string
  kind: VariantKind
  /** 展示用标签，如「1080P 无水印」「仅音频」 */
  label: string
  /** 分辨率或码率等补充说明 */
  detail?: string
  ext: string
  /** 字节数，部分平台不返回 */
  size?: number
  url: string
  /** B 站 DASH 音视频分离，需要 ffmpeg 合并 */
  needsMerge?: boolean
}

export interface MediaAuthor {
  name: string
  avatar?: string
  uid?: string
}

export interface ParseResult {
  platform: Platform
  /** 平台原始作品 ID */
  id: string
  title: string
  cover?: string
  author?: MediaAuthor
  /** 秒 */
  duration?: number
  /** 图集作品（抖音图文 / 小红书笔记） */
  images?: string[]
  stats?: Array<{ label: string; value: string }>
  variants: MediaVariant[]
  sourceUrl: string
  parsedAt: string
  /** 给用户的提示，例如「需合并音轨」「画质受登录态限制」 */
  notes?: string[]
}

export type ParseErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED'
  | 'RESOLVE_FAILED'
  | 'NOT_FOUND'
  | 'PROTECTED'
  | 'UPSTREAM'
  | 'TIMEOUT'
  | 'RATE_LIMITED'

export class ParseError extends Error {
  code: ParseErrorCode
  detail?: string

  constructor(code: ParseErrorCode, message: string, detail?: string) {
    super(message)
    this.name = 'ParseError'
    this.code = code
    this.detail = detail
  }
}
