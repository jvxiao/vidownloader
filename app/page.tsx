import Parser from '@/components/Parser'
import { VISIBLE_PLATFORM_RULES } from '@/lib/platform'
import { ENABLE_INTL_PLATFORMS } from '@/lib/features'

const FEATURES = [
  {
    glyph: '◈',
    title: '无水印原画质',
    desc: '直接对接平台播放地址，去掉水印参数，画质跟着源站走，不再二次压缩。',
  },
  {
    glyph: '☰',
    title: '多清晰度可选',
    desc: ENABLE_INTL_PLATFORMS
      ? '抖音按码率档位、快手按分辨率清单、B 站按 DASH 轨道逐条列出；海外平台由 yt-dlp 挑出全部档位。'
      : '抖音按码率档位、快手按分辨率清单、B 站按 DASH 轨道逐条列出，能拿到几个档就列几个。',
  },
  {
    glyph: '⚡',
    title: '服务端代下',
    desc: '浏览器直接跨域下载常被 CDN 拦掉，这里由服务端带上 Referer 转发，断点续传也支持。',
  },
  {
    glyph: '🛡',
    title: '不存文件不存链接',
    desc: '解析结果只在内存里缓存 60 秒，不做持久化，视频不会落到服务器磁盘上。',
  },
]

const STEPS = [
  { title: '复制分享链接', desc: '在 App 里点「分享 → 复制链接」，整段口令文案直接粘贴也行。' },
  { title: '粘贴并解析', desc: '自动识别平台，回车就开始解析，通常 1～3 秒出结果。' },
  { title: '选清晰度下载', desc: '点「下载」由服务端代下，或者复制直链丢给 IDM / Motrix。' },
]

const FAQ = [
  {
    q: '为什么 B 站下载下来是 m4s 文件？',
    a: 'B 站 1080P 以上采用 DASH 音视频分离，视频轨和音频轨是两个文件。下载两条后用 ffmpeg -i video.m4s -i audio.m4s -c copy out.mp4 合并即可，站点也会给出「需合并」标记。',
  },
  {
    q: '为什么不登录只能拿到 480P？',
    a: 'B 站对未登录请求限制清晰度。在 .env 里填 BILIBILI_COOKIE（浏览器登录后复制整段 Cookie），即可解锁 1080P 及以上。小红书、微博同理。',
  },
  ...(ENABLE_INTL_PLATFORMS
    ? [
        {
          q: '海外平台（YouTube / Facebook）怎么支持的？',
          a: '统一走服务端的 yt-dlp 引擎，它同时覆盖 YouTube、Facebook、Instagram、X、TikTok、Vimeo。服务器上 pipx install yt-dlp 即可；YouTube 另外配了 Piped / Invidious 公共实例兜底，yt-dlp 被风控时自动切换。Vercel 这类无状态环境跑不了外部进程，海外平台需走 PARSE_API_URL。',
        },
        {
          q: 'Facebook / Instagram 提示需要 Cookie？',
          a: '这两个平台对未登录请求几乎全拦（公开视频也常要登录态）。用浏览器插件导出 cookies.txt，在 .env 里把 YTDLP_COOKIES_FILE 指向该文件即可，一次配置长期有效，过期后重新导出。',
        },
      ]
    : [
        {
          q: '海外平台（YouTube / Facebook）怎么没了？',
          a: '这个站点部署在国内机房，出口访问不了 YouTube、Facebook 这些域名，解析必然超时，所以先把入口关掉了，只保留能真正跑通的国内平台。代码里 yt-dlp 引擎是完整的，拿到可用代理或把服务挪到海外节点后，设 NEXT_PUBLIC_ENABLE_INTL=1 重新部署就能开回来。',
        },
      ]),
  {
    q: '解析失败了怎么办？',
    a: '平台接口会变，也会对机房 IP 做风控。可以先刷新重试；持续失败时检查是不是短链过期，或者配置 PARSE_API_URL 接一个第三方聚合解析做兜底。',
  },
  {
    q: '可以部署到自己的服务器吗？',
    a: '可以。next build 之后用 node .next/standalone/server.js 起服务，或直接部署到 Vercel。注意选海外/香港节点更容易拿到直链，国内机房对部分平台风控更严。',
  },
]

export default function HomePage() {
  return (
    <main>
      <div className="container">
        <nav className="nav">
          <div className="brand">
            <span className="brand-mark">V</span>
            VidParse
            <small>视频解析下载</small>
          </div>
          <div className="nav-links">
            <a href="#parse">开始解析</a>
            <a href="#how">使用说明</a>
            <a href="#faq">常见问题</a>
            <a href="/api/health" target="_blank" rel="noreferrer">
              接口状态
            </a>
          </div>
        </nav>

        <header className="hero">
          <h1>
            一条链接，<span>原画质无水印</span>下载
          </h1>
          <p>
            {ENABLE_INTL_PLATFORMS
              ? `抖音、快手、哔哩哔哩、小红书、微博，加上海外 YouTube、Facebook、Instagram、X、TikTok、Vimeo，共 ${VISIBLE_PLATFORM_RULES.length} 个平台，粘贴就能解析。`
              : `抖音、快手、哔哩哔哩、小红书、微博，共 ${VISIBLE_PLATFORM_RULES.length} 个国内平台，粘贴就能解析。`}
          </p>
          <Parser />
        </header>

        <section className="features">
          {FEATURES.map((feature) => (
            <div className="feature" key={feature.title}>
              <div className="glyph">{feature.glyph}</div>
              <h3>{feature.title}</h3>
              <p>{feature.desc}</p>
            </div>
          ))}
        </section>

        <section className="block" id="how">
          <h2>三步搞定</h2>
          <div className="steps">
            {STEPS.map((step) => (
              <div className="step" key={step.title}>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </div>
            ))}
          </div>
        </section>

        <section className="block" id="faq">
          <h2>常见问题</h2>
          <div className="faq">
            {FAQ.map((item) => (
              <details key={item.q}>
                <summary>{item.q}</summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        <footer className="footer">
          <span>
            © {new Date().getFullYear()} VidParse · 仅供个人学习与内容备份使用
            <span className="footer-links">
              <a href="#how">使用说明</a>
              <a href="#faq">常见问题</a>
            </span>
          </span>
          <span>
            请遵守各平台用户协议与著作权法，不要用于商业传播 ·{' '}
            <a href="/api/health" target="_blank" rel="noreferrer">
              Open API
            </a>
          </span>
        </footer>
      </div>
    </main>
  )
}
