import { describe, expect, it } from 'vitest'
import {
  PLATFORM_RULES,
  VISIBLE_PLATFORM_GROUPS,
  VISIBLE_PLATFORM_RULES,
  detectPlatform,
  isPlatformEnabled,
} from '../lib/platform'
import { ENABLE_INTL_PLATFORMS, INTL_DISABLED_MESSAGE } from '../lib/features'

/**
 * 海外平台默认关闭（lib/features.ts）。这组用例守住「关掉之后不出漏子」：
 * 识别仍然准、芯片不再露、分发前就被挡回去。
 */
describe('海外平台开关', () => {
  it('默认关闭', () => {
    expect(ENABLE_INTL_PLATFORMS).toBe(false)
  })

  it('对外只暴露国内平台', () => {
    expect(VISIBLE_PLATFORM_RULES.map((rule) => rule.platform)).toEqual([
      'douyin',
      'kuaishou',
      'bilibili',
      'xiaohongshu',
      'weibo',
    ])
    expect(VISIBLE_PLATFORM_GROUPS.map((group) => group.key)).toEqual(['cn'])
  })

  it('完整规则表不受开关影响，识别海外链接依旧准确', () => {
    expect(PLATFORM_RULES).toHaveLength(11)
    expect(detectPlatform('https://youtu.be/dQw4w9WgXcQ')).toBe('youtube')
    expect(detectPlatform('https://www.facebook.com/watch/?v=1')).toBe('facebook')
    expect(detectPlatform('https://v.kuaishou.com/JLwbeIML')).toBe('kuaishou')
  })

  it('isPlatformEnabled 只对海外语义为 false', () => {
    expect(isPlatformEnabled('bilibili')).toBe(true)
    expect(isPlatformEnabled('weibo')).toBe(true)
    expect(isPlatformEnabled('generic')).toBe(true)
    for (const platform of ['youtube', 'facebook', 'instagram', 'twitter', 'tiktok', 'vimeo'] as const) {
      expect(isPlatformEnabled(platform)).toBe(false)
    }
  })

  it('下线提示里点名了具体平台，便于用户理解', () => {
    expect(INTL_DISABLED_MESSAGE).toContain('YouTube')
    expect(INTL_DISABLED_MESSAGE).toContain('暂时下线')
  })
})
