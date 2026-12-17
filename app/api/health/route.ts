import { NextResponse } from 'next/server'
import { isPlatformEnabled, PLATFORM_RULES } from '@/lib/platform'
import { ENABLE_INTL_PLATFORMS } from '@/lib/features'
import { ytdlpStatus } from '@/lib/parsers/ytdlp'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  const platforms = PLATFORM_RULES.map((rule) => ({
    platform: rule.platform,
    group: rule.group,
    name: rule.name,
    color: rule.color,
    hint: rule.hint,
    // 关掉的平台不算 ready：前端据此不渲染入口，运维一眼能看出是「下线」而非「故障」
    ready: isPlatformEnabled(rule.platform),
  }))

  const ytdlp = await ytdlpStatus()

  return NextResponse.json({
    ok: true,
    features: { intlPlatforms: ENABLE_INTL_PLATFORMS },
    engines: { ytdlp },
    version: '1.0.0',
    time: new Date().toISOString(),
    credentials: {
      bilibili: Boolean(process.env.BILIBILI_COOKIE),
      xiaohongshu: Boolean(process.env.XHS_COOKIE),
      weibo: Boolean(process.env.WEIBO_COOKIE),
      ytdlpCookies: Boolean(process.env.YTDLP_COOKIES_FILE),
      thirdParty: Boolean(process.env.PARSE_API_URL),
    },
    platforms,
  })
}
