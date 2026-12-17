import { describe, expect, it } from 'vitest'
import { detectPlatform, extractUrl, platformMeta } from '../lib/platform'
import { formatCount, formatDuration, formatSize, safeFileName } from '../lib/format'

describe('extractUrl', () => {
  it('从抖音分享文案里抠出链接', () => {
    const text = '7.68 复制打开抖音，看看【某某的作品】超好看 https://v.douyin.com/iRNBho6u/ 复制此链接'
    expect(extractUrl(text)).toBe('https://v.douyin.com/iRNBho6u/')
  })

  it('去掉链接尾部的中文标点', () => {
    expect(extractUrl('看这个 https://v.kuaishou.com/abc123，太好笑了')).toBe(
      'https://v.kuaishou.com/abc123',
    )
  })

  it('只给 BV 号也能补成完整地址', () => {
    expect(extractUrl('BV1GJ411x7h7')).toBe('https://www.bilibili.com/video/BV1GJ411x7h7')
  })

  it('没有链接时返回 null', () => {
    expect(extractUrl('随便一句话')).toBeNull()
    expect(extractUrl('')).toBeNull()
  })
})

describe('detectPlatform', () => {
  const cases: Array<[string, string]> = [
    ['https://v.douyin.com/iRNBho6u/', 'douyin'],
    ['https://www.douyin.com/video/7300000000000000000', 'douyin'],
    ['https://v.kuaishou.com/abc123', 'kuaishou'],
    ['https://www.kuaishou.com/short-video/3xf8abc', 'kuaishou'],
    ['https://b23.tv/abcdEF', 'bilibili'],
    ['https://www.bilibili.com/video/BV1GJ411x7h7?p=2', 'bilibili'],
    ['https://www.xiaohongshu.com/explore/65f0a1b2c3d4e5f60718293a', 'xiaohongshu'],
    ['https://xhslink.com/a/abc', 'xiaohongshu'],
    ['https://weibo.com/1234567890/NabcdEFGhi', 'weibo'],
    ['https://t.cn/A6abcdEF', 'weibo'],
  ]

  it.each(cases)('%s → %s', (url, platform) => {
    expect(detectPlatform(url)).toBe(platform)
  })

  it('未知站点归为 generic', () => {
    expect(detectPlatform('https://example.com/video/1')).toBe('generic')
    expect(detectPlatform('not a url')).toBe('generic')
  })

  it('平台元信息可查', () => {
    expect(platformMeta('douyin').name).toBe('抖音')
    expect(platformMeta('generic').name).toBe('其他站点')
  })
})

describe('格式化', () => {
  it('时长', () => {
    expect(formatDuration(65)).toBe('01:05')
    expect(formatDuration(3725)).toBe('1:02:05')
    expect(formatDuration(undefined)).toBe('--:--')
    expect(formatDuration(0)).toBe('--:--')
  })

  it('体积', () => {
    expect(formatSize(512)).toBe('512B')
    expect(formatSize(1024 * 1024 * 12.5)).toBe('12.5MB')
    expect(formatSize(undefined)).toBe('')
  })

  it('互动数', () => {
    expect(formatCount(12345)).toBe('1.2万')
    expect(formatCount(230000000)).toBe('2.3亿')
    expect(formatCount(999)).toBe('999')
  })

  it('文件名过滤非法字符', () => {
    expect(safeFileName('a/b:c*d?', 'mp4')).toBe('abcd.mp4')
    expect(safeFileName('', 'mp4')).toBe('video.mp4')
    expect(safeFileName('很长的标题', 'mp4', '-1')).toBe('很长的标题-1.mp4')
  })
})
