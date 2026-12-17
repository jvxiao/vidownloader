import type { Platform } from './types'
import { ENABLE_INTL_PLATFORMS } from './features'

export type PlatformGroup = 'cn' | 'intl'

interface PlatformRule {
  platform: Platform
  name: string
  color: string
  hosts: RegExp
  hint: string
  group: PlatformGroup
}

/** 顺序有意义：先匹配更具体的短链域名 */
export const PLATFORM_RULES: PlatformRule[] = [
  {
    platform: 'douyin',
    group: 'cn',
    name: '抖音',
    color: '#fe2c55',
    hosts: /(^|\.)((v|www)\.douyin\.com|douyin\.com|iesdouyin\.com|douyin\.cn)$/i,
    hint: '复制抖音分享链接，形如 v.douyin.com/xxxx',
  },
  {
    platform: 'kuaishou',
    group: 'cn',
    name: '快手',
    color: '#ff6a00',
    hosts: /(^|\.)((v|www|m)\.kuaishou\.com|kuaishou\.com|kuaishouapp\.com|chenzhongtech\.com|gifshow\.com)$/i,
    hint: '复制快手分享链接，形如 v.kuaishou.com/xxxx',
  },
  {
    platform: 'bilibili',
    group: 'cn',
    name: '哔哩哔哩',
    color: '#00aeec',
    hosts: /(^|\.)(b23\.tv|bili2233\.cn|bilibili\.com|biliimg\.com)$/i,
    hint: '支持 BV 号、av 号、b23.tv 短链，可带 ?p= 分 P',
  },
  {
    platform: 'xiaohongshu',
    group: 'cn',
    name: '小红书',
    color: '#ff2442',
    hosts: /(^|\.)(xhslink\.com|xiaohongshu\.com)$/i,
    hint: '复制笔记分享链接，形如 xhslink.com/xxxx',
  },
  {
    platform: 'weibo',
    group: 'cn',
    name: '微博',
    color: '#e6162d',
    hosts: /(^|\.)(weibo\.com|weibo\.cn|t\.cn|video\.weibo\.com)$/i,
    hint: '支持微博正文页与 t.cn 短链',
  },
  {
    platform: 'youtube',
    group: 'intl',
    name: 'YouTube',
    color: '#ff0033',
    hosts: /(^|\.)(youtu\.be|youtube\.com|youtube-nocookie\.com)$/i,
    hint: '支持 watch?v=、youtu.be、shorts、live 链接',
  },
  {
    platform: 'facebook',
    group: 'intl',
    name: 'Facebook',
    color: '#1877f2',
    hosts: /(^|\.)(facebook\.com|fb\.watch|fb\.me|fbsbx\.com)$/i,
    hint: '支持视频页、fb.watch 短链、Reels',
  },
  {
    platform: 'instagram',
    group: 'intl',
    name: 'Instagram',
    color: '#e1306c',
    hosts: /(^|\.)(instagram\.com|instagr\.am|ddinstagram\.com)$/i,
    hint: '支持帖文、Reels、IGTV',
  },
  {
    platform: 'twitter',
    group: 'intl',
    name: 'X / Twitter',
    color: '#e7e9ea',
    hosts: /(^|\.)(twitter\.com|x\.com|t\.co)$/i,
    hint: '支持推文与视频卡片',
  },
  {
    platform: 'tiktok',
    group: 'intl',
    name: 'TikTok',
    color: '#25f4ee',
    hosts: /(^|\.)(tiktok\.com|vm\.tiktok\.com|vt\.tiktok\.com)$/i,
    hint: '支持 @用户/video/ID 与短链',
  },
  {
    platform: 'vimeo',
    group: 'intl',
    name: 'Vimeo',
    color: '#1ab7ea',
    hosts: /(^|\.)(vimeo\.com|player\.vimeo\.com)$/i,
    hint: '支持 vimeo.com/ID 与频道视频',
  },
]

export const UNKNOWN_PLATFORM_META = {
  platform: 'generic' as Platform,
  group: 'cn' as PlatformGroup,
  name: '其他站点',
  color: '#8b95a5',
  hint: '未识别的站点会尝试读取页面 og:video 信息',
}

export const PLATFORM_GROUPS: Array<{ key: PlatformGroup; label: string }> = [
  { key: 'cn', label: '国内' },
  { key: 'intl', label: '海外' },
]

/**
 * 对外展示的平台 = 实际可用的平台。
 * 海外平台默认关掉（见 lib/features.ts），关掉后前端不渲染芯片、后端不接单，
 * 避免用户点了才发现解析不了。识别逻辑仍然保留，这样能给出「已下线」的明确提示，
 * 而不是含糊的「未识别链接」。
 */
export const VISIBLE_PLATFORM_RULES = PLATFORM_RULES.filter(
  (rule) => ENABLE_INTL_PLATFORMS || rule.group === 'cn',
)

export const VISIBLE_PLATFORM_GROUPS = PLATFORM_GROUPS.filter(
  (group) => ENABLE_INTL_PLATFORMS || group.key === 'cn',
)

/** 这个平台当前是否对外开放 */
export function isPlatformEnabled(platform: Platform): boolean {
  const rule = PLATFORM_RULES.find((item) => item.platform === platform)
  if (!rule || rule.group === 'cn') return true
  return ENABLE_INTL_PLATFORMS
}

/**
 * 从一段分享文案里抠出第一个 http(s) 链接。
 * 抖音/快手的分享文案里前面还有一堆口令，直接取整段会解析失败。
 */
export function extractUrl(input: string): string | null {
  if (!input) return null
  const trimmed = input.trim()
  const match = /https?:\/\/[^\s，。、""'）)】]+/i.exec(trimmed)
  if (match) return match[0].replace(/[.,;]+$/, '')
  // 用户可能只贴了域名后的部分，或者纯 BV 号
  const bv = /\b(BV[0-9A-Za-z]{10})\b/.exec(trimmed)
  if (bv) return `https://www.bilibili.com/video/${bv[1]}`
  const av = /\bav(\d{1,12})\b/i.exec(trimmed)
  if (av) return `https://www.bilibili.com/video/av${av[1]}`
  return null
}

export function detectPlatform(url: string): Platform {
  let host = ''
  try {
    host = new URL(url).hostname
  } catch {
    return 'generic'
  }
  for (const rule of PLATFORM_RULES) {
    if (rule.hosts.test(host)) return rule.platform
  }
  return 'generic'
}

export function platformMeta(platform: Platform) {
  return PLATFORM_RULES.find((rule) => rule.platform === platform) ?? UNKNOWN_PLATFORM_META
}

/** 下载视频时该带的 Referer，缺了会被 CDN 403 */
export const PLATFORM_REFERER: Record<Platform, string> = {
  douyin: 'https://www.douyin.com/',
  kuaishou: 'https://www.kuaishou.com/',
  bilibili: 'https://www.bilibili.com/',
  xiaohongshu: 'https://www.xiaohongshu.com/',
  weibo: 'https://weibo.com/',
  youtube: 'https://www.youtube.com/',
  facebook: 'https://www.facebook.com/',
  instagram: 'https://www.instagram.com/',
  twitter: 'https://x.com/',
  tiktok: 'https://www.tiktok.com/',
  vimeo: 'https://vimeo.com/',
  generic: '',
}
