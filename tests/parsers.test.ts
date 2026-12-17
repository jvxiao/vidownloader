import { describe, expect, it } from 'vitest'
import { extractJsonAfter, findDeep, readMeta } from '../lib/http'
import { mapDouyinItem } from '../lib/parsers/douyin'
import { extractApolloState, mapKuaishouPhoto, pickKuaishouPhoto } from '../lib/parsers/kuaishou'
import { mapBilibiliView, parseBilibiliTarget } from '../lib/parsers/bilibili'
import { mapXiaohongshuNote } from '../lib/parsers/xiaohongshu'
import { mapWeiboStatus } from '../lib/parsers/weibo'
import { dedupeVariants, guessExt, qualityLabel } from '../lib/parsers/shared'

describe('HTML / JSON 提取', () => {
  it('按标记抓取完整 JSON，字符串里的括号不干扰配对', () => {
    const html = `<script>window._ROUTER_DATA = {"a":{"b":"含 { 花括号 } 的字符串"},"c":[1,2]};</script>`
    const data = extractJsonAfter(html, '_ROUTER_DATA') as Record<string, any>
    expect(data.a.b).toBe('含 { 花括号 } 的字符串')
    expect(data.c).toEqual([1, 2])
  })

  it('标记不存在时返回 null', () => {
    expect(extractJsonAfter('<html></html>', '_ROUTER_DATA')).toBeNull()
  })

  it('深度查找', () => {
    const tree = { x: { y: { item_list: [{ aweme_id: '1' }] } } }
    const hit = findDeep<Record<string, any>>(tree, (node) => Boolean((node as any)?.item_list))
    expect(hit?.item_list[0].aweme_id).toBe('1')
  })

  it('读取 meta 标签', () => {
    const html = '<meta property="og:video" content="https://cdn.example.com/a.mp4">'
    expect(readMeta(html, 'og:video')).toBe('https://cdn.example.com/a.mp4')
  })
})

describe('通用工具', () => {
  it('猜测扩展名', () => {
    expect(guessExt('https://a.com/v.mp4?x=1')).toBe('mp4')
    expect(guessExt('https://a.com/v.m4s')).toBe('m4s')
    expect(guessExt('https://a.com/no-ext')).toBe('mp4')
  })

  it('清晰度标签', () => {
    expect(qualityLabel(1080)).toBe('1080P')
    expect(qualityLabel(undefined, 'adapt_540_1')).toBe('540P')
  })

  it('按地址去重', () => {
    const list = dedupeVariants([
      { id: '1', kind: 'video', label: 'A', ext: 'mp4', url: 'https://x/1.mp4' },
      { id: '2', kind: 'video', label: 'B', ext: 'mp4', url: 'https://x/1.mp4' },
      { id: '3', kind: 'video', label: 'C', ext: 'mp4', url: 'https://x/2.mp4' },
    ])
    expect(list).toHaveLength(2)
    expect(list[0].label).toBe('A')
  })
})

describe('抖音映射', () => {
  const item = {
    aweme_id: '7300000000000000000',
    desc: '一个测试视频',
    author: {
      nickname: '作者A',
      uid: '123456',
      avatar_thumb: { url_list: ['https://p3.douyinpic.com/avatar.jpeg'] },
    },
    video: {
      duration: 15200,
      cover: { url_list: ['https://p3.douyinpic.com/cover.jpeg'] },
      origin_cover: { url_list: ['https://p3.douyinpic.com/origin.jpeg'] },
      play_addr: {
        url_list: ['https://aweme.snssdk.com/aweme/v1/playwm/?video_id=v0300&ratio=720p&line=0'],
        data_size: 1234567,
      },
      bit_rate: [
        {
          gear_name: '1080p_normal',
          play_addr: { url_list: ['https://v3.douyinvod.com/a/video.mp4'], height: 1080, data_size: 9000000 },
        },
        {
          gear_name: '720p_normal',
          play_addr: { url_list: ['https://v3.douyinvod.com/b/video.mp4'], height: 720 },
        },
      ],
    },
    statistics: { digg_count: 12000, comment_count: 34, share_count: 5 },
  }

  it('输出多档清晰度并去掉水印', () => {
    const result = mapDouyinItem(item, 'https://v.douyin.com/abc/')
    expect(result.platform).toBe('douyin')
    expect(result.title).toBe('一个测试视频')
    expect(result.cover).toBe('https://p3.douyinpic.com/origin.jpeg')
    expect(result.author?.name).toBe('作者A')
    expect(result.duration).toBe(15)
    expect(result.variants).toHaveLength(3)
    expect(result.variants[0].label).toBe('1080P 无水印')
    const primary = result.variants.find((variant) => variant.id === 'primary')
    expect(primary?.url).not.toContain('playwm')
    expect(primary?.url).toContain('/play/')
  })

  it('图文作品输出图片列表', () => {
    const imageItem = {
      aweme_id: '7300000000000000001',
      desc: '图文笔记',
      images: [
        { url_list: ['https://p3.douyinpic.com/1.jpeg'] },
        { url_list: ['https://p3.douyinpic.com/2.jpeg'] },
      ],
    }
    const result = mapDouyinItem(imageItem, 'https://v.douyin.com/def/')
    expect(result.images).toHaveLength(2)
    expect(result.notes?.[0]).toContain('图文作品')
  })
})

describe('快手映射', () => {
  const manifest = JSON.stringify({
    adaptationSet: [
      {
        representation: [
          { url: 'https://v1.kwaicdn.com/1080.mp4', width: 1920, height: 1080, avgBitrate: 2000000, qualityLabel: '1080p' },
          { url: 'https://v1.kwaicdn.com/720.mp4', width: 1280, height: 720, avgBitrate: 1200000, qualityLabel: '720p' },
        ],
      },
    ],
  })

  const state = {
    defaultClient: {
      'VisionVideoDetailPhoto:3xabc': {
        id: '3xabc',
        caption: '快手测试作品',
        duration: 21000,
        photoUrl: '//v2.kwaicdn.com/origin.mp4',
        coverUrl: '//p2.a.yximgs.com/cover.jpg',
        manifest,
        author: { $ref: 'VisionVideoDetailAuthor:99' },
      },
      'VisionVideoDetailAuthor:99': { id: '99', name: '快手作者', headUrl: 'https://p2.a.yximgs.com/head.jpg' },
    },
  }

  it('解析 Apollo 状态并挑选作品', () => {
    const { photo, client } = pickKuaishouPhoto(state, '3xabc')
    expect(photo.caption).toBe('快手测试作品')

    const result = mapKuaishouPhoto(photo, client, 'https://v.kuaishou.com/abc')
    expect(result.platform).toBe('kuaishou')
    expect(result.duration).toBe(21)
    expect(result.author?.name).toBe('快手作者')
    expect(result.variants[0].label).toBe('1080P 无水印')
    expect(result.variants[0].url).toBe('https://v1.kwaicdn.com/1080.mp4')
    expect(result.variants.some((variant) => variant.url === 'https://v2.kwaicdn.com/origin.mp4')).toBe(true)
    expect(result.cover).toBe('https://p2.a.yximgs.com/cover.jpg')
  })

  it('兼容 JSON.parse("...") 形式的初始化数据', () => {
    const html = `<script>window.__APOLLO_STATE__=JSON.parse("{\\"defaultClient\\":{\\"VisionVideoDetailPhoto:x\\":{\\"id\\":\\"x\\",\\"caption\\":\\"hi\\"}}}")</script>`
    const parsed = extractApolloState(html)
    expect((parsed as any).defaultClient['VisionVideoDetailPhoto:x'].caption).toBe('hi')
  })
})

describe('B 站映射', () => {
  const view = {
    code: 0,
    data: {
      bvid: 'BV1GJ411x7h7',
      aid: 123456,
      title: 'B 站测试视频',
      pic: '//i0.hdslb.com/cover.jpg',
      duration: 300,
      owner: { mid: 42, name: 'UP主', face: '//i0.hdslb.com/face.jpg' },
      stat: { view: 10000, danmaku: 20, like: 300 },
      pages: [{ cid: 111, page: 1, part: 'P1', duration: 300 }],
    },
  }

  const dash = {
    video: [
      { id: 80, baseUrl: 'https://upos-sz.bilivideo.com/v80.m4s', width: 1920, height: 1080, bandwidth: 3000000, codecid: 7 },
      { id: 80, baseUrl: 'https://upos-sz.bilivideo.com/v80-hevc.m4s', width: 1920, height: 1080, bandwidth: 2000000, codecid: 12 },
      { id: 64, baseUrl: 'https://upos-sz.bilivideo.com/v64.m4s', width: 1280, height: 720, bandwidth: 1500000, codecid: 7 },
    ],
    audio: [{ id: 30280, baseUrl: 'https://upos-sz.bilivideo.com/a.m4s', bandwidth: 192000 }],
  }

  it('解析 BV 号与分 P', () => {
    expect(parseBilibiliTarget('https://www.bilibili.com/video/BV1GJ411x7h7?p=3')).toEqual({
      bvid: 'BV1GJ411x7h7',
      aid: undefined,
      page: 3,
    })
    expect(parseBilibiliTarget('https://b23.tv/xyz')?.bvid).toBeUndefined()
  })

  it('同清晰度优先 H.264，并标记需合并', () => {
    const target = { bvid: 'BV1GJ411x7h7', page: 1 }
    const result = mapBilibiliView(view, dash, target, 'https://www.bilibili.com/video/BV1GJ411x7h7')

    const videos = result.variants.filter((variant) => variant.kind === 'video')
    expect(videos).toHaveLength(2)
    expect(videos[0].label).toBe('1080P 视频轨')
    expect(videos[0].url).toContain('v80.m4s')
    expect(videos[0].needsMerge).toBe(true)
    expect(result.variants.some((variant) => variant.kind === 'audio')).toBe(true)
    expect(result.notes?.[0]).toContain('ffmpeg')
    expect(result.cover).toBe('https://i0.hdslb.com/cover.jpg')
    expect(result.duration).toBe(300)
  })

  it('只有 durl 时返回整段 mp4', () => {
    const target = { bvid: 'BV1GJ411x7h7', page: 1 }
    const result = mapBilibiliView(view, { durl: [{ url: 'https://upos.bilivideo.com/full.mp4', size: 2048 }] }, target, 'x')
    expect(result.variants).toHaveLength(1)
    expect(result.variants[0].ext).toBe('mp4')
  })
})

describe('小红书映射', () => {
  const note = {
    noteId: '65f0a1b2c3d4e5f60718293a',
    title: '小红书标题',
    desc: '正文内容',
    user: { nickname: '小红薯', avatar: 'https://sns-avatar.xhscdn.com/a.jpg', userId: 'u1' },
    imageList: [
      { urlDefault: 'https://sns-img.xhscdn.com/1.jpg' },
      { urlDefault: 'https://sns-img.xhscdn.com/2.jpg' },
    ],
    video: {
      media: {
        stream: {
          h264: [
            { masterUrl: 'https://sns-video.xhscdn.com/v.mp4', height: 1280 },
          ],
        },
      },
      capa: { duration: 30000 },
    },
  }

  it('提取视频与图片', () => {
    const result = mapXiaohongshuNote(note, 'https://www.xiaohongshu.com/explore/65f0a1b2c3d4e5f60718293a')
    expect(result.title).toBe('小红书标题')
    expect(result.images).toHaveLength(2)
    expect(result.variants[0].label).toContain('1280P')
    expect(result.duration).toBe(30)
  })
})

describe('微博映射', () => {
  it('优先高清流', () => {
    const status = {
      id: '4999999999',
      text_raw: '微博正文 <a href="#">@某人</a>',
      user: { screen_name: '微博作者', avatar_large: 'https://tvax1.sinaimg.cn/a.jpg', id: 7 },
      page_info: {
        page_pic: { url: 'https://wx1.sinaimg.cn/cover.jpg' },
        media_info: {
          stream_url: 'https://f.video.weibocdn.com/sd.mp4',
          stream_url_hd: 'https://f.video.weibocdn.com/hd.mp4',
          duration: 45000,
        },
      },
    }
    const result = mapWeiboStatus(status, 'https://weibo.com/1/Nabc')
    expect(result.title).toBe('微博正文 @某人')
    expect(result.variants[0].url).toContain('hd.mp4')
    expect(result.variants).toHaveLength(2)
    expect(result.duration).toBe(45)
  })
})
