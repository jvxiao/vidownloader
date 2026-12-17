import { describe, expect, it } from 'vitest'
import { detectPlatform, PLATFORM_RULES, platformMeta, PLATFORM_GROUPS } from '../lib/platform'
import { mapYtdlpInfo } from '../lib/parsers/ytdlp'
import { extractYoutubeId, mapInvidiousVideo, mapPipedStreams } from '../lib/parsers/youtube'

const GVIDEO = 'https://rr1---sn-abc.googlevideo.com/videoplayback?itag='

describe('海外平台识别', () => {
  const cases: Array<[string, string]> = [
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'youtube'],
    ['https://m.youtube.com/shorts/dQw4w9WgXcQ', 'youtube'],
    ['https://www.facebook.com/watch/?v=123456', 'facebook'],
    ['https://fb.watch/abcdefg/', 'facebook'],
    ['https://www.instagram.com/reel/Cabc123/', 'instagram'],
    ['https://x.com/user/status/1234567890', 'twitter'],
    ['https://twitter.com/user/status/1234567890', 'twitter'],
    ['https://www.tiktok.com/@user/video/7300000000000000000', 'tiktok'],
    ['https://vimeo.com/123456789', 'vimeo'],
  ]

  it.each(cases)('%s → %s', (url, platform) => {
    expect(detectPlatform(url)).toBe(platform)
  })

  it('国内平台不会被海外规则抢走', () => {
    expect(detectPlatform('https://www.bilibili.com/video/BV1GJ411x7h7')).toBe('bilibili')
    expect(detectPlatform('https://v.douyin.com/abc/')).toBe('douyin')
  })

  it('平台分组完整', () => {
    expect(PLATFORM_GROUPS.map((group) => group.key)).toEqual(['cn', 'intl'])
    expect(PLATFORM_RULES.filter((rule) => rule.group === 'intl')).toHaveLength(6)
    expect(platformMeta('youtube').name).toBe('YouTube')
  })
})

describe('YouTube ID 提取', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('%s', (url, id) => {
    expect(extractYoutubeId(url)).toBe(id)
  })

  it('非 YouTube 链接返回 null', () => {
    expect(extractYoutubeId('https://vimeo.com/1')).toBeNull()
  })
})

describe('yt-dlp 格式映射', () => {
  const info = {
    id: 'dQw4w9WgXcQ',
    title: '测试视频 Title',
    uploader: '某频道',
    uploader_id: '@channel',
    thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/maxresdefault.jpg',
    duration: 213,
    view_count: 1_000_000,
    like_count: 50_000,
    comment_count: 1_200,
    formats: [
      { format_id: '18', ext: 'mp4', height: 360, vcodec: 'avc1', acodec: 'mp4a', tbr: 500, url: `${GVIDEO}18`, protocol: 'https', filesize: 2_000_000 },
      { format_id: '22', ext: 'mp4', height: 720, vcodec: 'avc1', acodec: 'mp4a', tbr: 1500, url: `${GVIDEO}22`, protocol: 'https', filesize: 9_000_000 },
      { format_id: '137', ext: 'mp4', height: 1080, vcodec: 'avc1', acodec: 'none', tbr: 4000, url: `${GVIDEO}137`, protocol: 'https', filesize_approx: 50_000_000 },
      { format_id: '248', ext: 'webm', height: 1080, vcodec: 'vp9', acodec: 'none', tbr: 3000, url: `${GVIDEO}248`, protocol: 'https' },
      { format_id: '251', ext: 'webm', height: 720, vcodec: 'vp9', acodec: 'none', tbr: 2000, url: `${GVIDEO}251`, protocol: 'https' },
      { format_id: '140', ext: 'm4a', vcodec: 'none', acodec: 'mp4a', abr: 128, url: `${GVIDEO}140`, protocol: 'https', filesize: 1_500_000 },
      { format_id: 'hls', ext: 'mp4', protocol: 'm3u8_native', url: 'https://manifest.example.com/x.m3u8' },
    ],
  }

  it('单文件优先，高清补分离轨，并附一条音频', () => {
    const result = mapYtdlpInfo(info, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtube')

    expect(result.platform).toBe('youtube')
    expect(result.title).toBe('测试视频 Title')
    expect(result.duration).toBe(213)
    expect(result.author?.name).toBe('某频道')

    const videos = result.variants.filter((variant) => variant.kind === 'video')
    // 单文件按分辨率降序；1080P 只有分离轨（同高度保留码率更高的 mp4，丢掉 vp9）
    expect(videos.map((variant) => variant.label)).toEqual(['720P 含音轨', '360P 含音轨', '1080P 视频轨'])
    expect(videos[0].needsMerge).toBeUndefined()
    expect(videos[2].needsMerge).toBe(true)
    expect(videos[2].url).toContain('itag=137')

    const audio = result.variants.find((variant) => variant.kind === 'audio')
    expect(audio?.ext).toBe('m4a')
    expect(result.notes?.[0]).toContain('ffmpeg')
    // m3u8 清单不应出现在直链里
    expect(result.variants.some((variant) => variant.url.includes('.m3u8'))).toBe(false)
  })

  it('只有单文件时不提示合并，也不塞音频轨', () => {
    const simple = {
      id: 'x',
      title: 'Facebook 视频',
      duration: 30,
      formats: [
        { format_id: 'sd', ext: 'mp4', height: 480, vcodec: 'h264', acodec: 'aac', url: 'https://video.xx.fbcdn.net/sd.mp4', protocol: 'https' },
        { format_id: 'hd', ext: 'mp4', height: 720, vcodec: 'h264', acodec: 'aac', url: 'https://video.xx.fbcdn.net/hd.mp4', protocol: 'https' },
      ],
    }
    const result = mapYtdlpInfo(simple, 'https://www.facebook.com/watch/?v=1', 'facebook')
    expect(result.variants).toHaveLength(2)
    expect(result.variants[0].label).toBe('720P 含音轨')
    expect(result.notes).toBeUndefined()
  })

  it('没有可用格式时报 NOT_FOUND', () => {
    expect(() => mapYtdlpInfo({ id: 'x', title: 't', formats: [] }, 'https://x.com/a', 'twitter')).toThrow(
      /没有拿到可直接下载的地址/,
    )
  })
})

describe('Piped / Invidious 映射', () => {
  it('Piped：按 quality 字符串识别分辨率', () => {
    const result = mapPipedStreams(
      {
        title: 'Piped 视频',
        uploader: '频道',
        thumbnailUrl: 'https://i.ytimg.com/a.jpg',
        duration: 100,
        views: 500,
        videoStreams: [
          { url: 'https://x/720.mp4', quality: '720p', videoOnly: false, bitrate: 1000, contentLength: '1000' },
          { url: 'https://x/1080.mp4', quality: '1080p', videoOnly: true, bitrate: 3000 },
        ],
        audioStreams: [{ url: 'https://x/a.m4a', bitrate: 128, codec: 'mp4a' }],
      },
      'https://youtu.be/x',
    )
    expect(result.variants[0].label).toBe('720P 含音轨')
    expect(result.variants[1].needsMerge).toBe(true)
    expect(result.variants[2].kind).toBe('audio')
  })

  it('Invidious：从 resolution 字段取高度', () => {
    const result = mapInvidiousVideo(
      {
        title: 'Invidious 视频',
        author: '作者',
        lengthSeconds: 60,
        viewCount: 10,
        formatStreams: [{ url: 'https://x/360.mp4', resolution: '640x360', itag: '18' }],
        adaptiveFormats: [
          { url: 'https://x/2160.mp4', resolution: '3840x2160', type: 'video/mp4; codecs="avc1"', itag: '313', bitrate: 9000 },
          { url: 'https://x/a.m4a', type: 'audio/mp4; codecs="mp4a"', itag: '140', bitrate: 128 },
        ],
      },
      'https://youtu.be/x',
    )
    expect(result.duration).toBe(60)
    expect(result.variants.map((variant) => variant.label)).toEqual(['360P 含音轨', '4K 视频轨', '音频轨'])
  })
})
