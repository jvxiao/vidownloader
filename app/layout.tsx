import type { Metadata, Viewport } from 'next'
import './globals.css'

export const metadata: Metadata = {
  title: '视频解析下载 · 抖音 / 快手 / 哔哩哔哩 无水印',
  description:
    '粘贴分享链接即可解析抖音、快手、哔哩哔哩、小红书、微博等平台的视频，支持多清晰度无水印下载，免安装、免登录。',
  keywords: ['视频解析', '无水印下载', '抖音下载', '快手下载', 'B站视频下载', '视频提取'],
  openGraph: {
    title: '视频解析下载 · 多平台无水印',
    description: '抖音、快手、哔哩哔哩、小红书、微博，一条链接搞定',
    type: 'website',
  },
}

export const viewport: Viewport = {
  themeColor: '#06070b',
  width: 'device-width',
  initialScale: 1,
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  )
}
