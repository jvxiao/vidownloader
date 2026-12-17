#!/usr/bin/env node
/**
 * 线上快速验证：逐个平台打一发 /api/parse，打印结果。
 * 用法：
 *   node scripts/smoke.mjs                       # 打本地 3000
 *   BASE=https://your.site node scripts/smoke.mjs
 *   node scripts/smoke.mjs <url1> <url2>         # 只测指定链接
 */
const BASE = process.env.BASE ?? 'http://127.0.0.1:3000'

const SAMPLES = [
  ['bilibili', 'https://www.bilibili.com/video/BV1GJ411x7h7'],
  ['douyin', 'https://www.douyin.com/video/7172831829785988383'],
  ['kuaishou', 'https://www.kuaishou.com/short-video/3xf8abcde'],
  ['youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'],
  ['facebook', 'https://www.facebook.com/watch/?v=10153231379946729'],
  ['generic', 'https://www.w3.org/'],
]

const targets = process.argv.slice(2).length
  ? process.argv.slice(2).map((url) => ['custom', url])
  : SAMPLES

async function check(name, url) {
  const started = Date.now()
  try {
    const res = await fetch(`${BASE}/api/parse?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(30_000),
    })
    const body = await res.json()
    const cost = Date.now() - started
    if (body.ok) {
      const { platform, title, variants, notes } = body.data
      console.log(`✓ ${name.padEnd(10)} ${cost}ms  ${platform}  ${variants.length} 个资源  ${title.slice(0, 28)}`)
      for (const note of notes ?? []) console.log(`    · ${note}`)
    } else {
      console.log(`✗ ${name.padEnd(10)} ${cost}ms  [${body.error.code}] ${body.error.message}`)
    }
  } catch (error) {
    console.log(`✗ ${name.padEnd(10)} 请求失败：${error.message}`)
  }
}

console.log(`→ ${BASE}\n`)
for (const [name, url] of targets) {
  await check(name, url)
}
