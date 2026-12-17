import { ParseError, type ParseResult, type Platform } from '../types'
import { detectPlatform, extractUrl, isPlatformEnabled } from '../platform'
import { INTL_DISABLED_MESSAGE } from '../features'
import { parseDouyin } from './douyin'
import { parseKuaishou } from './kuaishou'
import { parseBilibili } from './bilibili'
import { parseXiaohongshu } from './xiaohongshu'
import { parseWeibo } from './weibo'
import { parseYoutube } from './youtube'
import { parseWithYtdlp } from './ytdlp'
import { parseGeneric } from './generic'
import { parseWithThirdParty } from '../thirdparty'

/**
 * 平台分发表。
 * 国内平台各写了定制解析器（它们的接口没有标准协议），
 * 海外平台统一交给 yt-dlp 引擎，一个引擎覆盖 YouTube/Facebook/IG/X/TikTok/Vimeo。
 */
export const PARSERS: Record<Platform, (url: string) => Promise<ParseResult>> = {
  douyin: parseDouyin,
  kuaishou: parseKuaishou,
  bilibili: parseBilibili,
  xiaohongshu: parseXiaohongshu,
  weibo: parseWeibo,
  youtube: parseYoutube,
  facebook: (url) => parseWithYtdlp(url, 'facebook'),
  instagram: (url) => parseWithYtdlp(url, 'instagram'),
  twitter: (url) => parseWithYtdlp(url, 'twitter'),
  tiktok: (url) => parseWithYtdlp(url, 'tiktok'),
  vimeo: (url) => parseWithYtdlp(url, 'vimeo'),
  generic: parseGeneric,
}

/** 统一入口：识别平台 → 调对应解析器 → 失败时尝试第三方兜底 */
export async function parseUrl(input: string): Promise<ParseResult> {
  const url = extractUrl(input)
  if (!url) {
    throw new ParseError('INVALID_URL', '没有识别到有效链接，请粘贴完整的分享链接')
  }

  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new ParseError('INVALID_URL', '链接格式不正确')
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    throw new ParseError('INVALID_URL', '只支持 http / https 链接')
  }

  const platform = detectPlatform(url)
  if (!isPlatformEnabled(platform)) {
    // 网络层就够不着这些站点，别再让用户等 yt-dlp 的超时
    throw new ParseError('UNSUPPORTED', INTL_DISABLED_MESSAGE, url)
  }
  const parser = PARSERS[platform]

  try {
    return await parser(url)
  } catch (error) {
    const normalized =
      error instanceof ParseError
        ? error
        : new ParseError('UPSTREAM', '解析失败，平台可能调整了接口', String(error))

    const fallback = await parseWithThirdParty(url).catch(() => null)
    if (fallback) {
      fallback.notes = [...(fallback.notes ?? []), '本地解析失败，结果来自备用解析通道']
      return fallback
    }
    throw normalized
  }
}

export { parseDouyin, parseKuaishou, parseBilibili, parseXiaohongshu, parseWeibo, parseGeneric }
