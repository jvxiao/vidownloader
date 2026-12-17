# VidParse · 多平台视频解析下载站

一个可以直接上线运营的视频解析站：粘贴链接，服务端解析出无水印直链，浏览器一键下载。当前对外开放 **抖音 / 快手 / 哔哩哔哩 / 小红书 / 微博** 5 个国内平台。

基于 **Next.js 15 App Router + TypeScript** 构建，国内平台用原生 `fetch` 直连平台接口（零运行时依赖），自带下载代理、限流、内存缓存和 63 个单元测试。

> **海外平台目前是关闭状态。** YouTube / Facebook / Instagram / X / TikTok / Vimeo 的解析代码完整保留（`yt-dlp` 引擎，覆盖 1800+ 站点），但部署这台机器的机房出口连不上这些域名（一律 503 / DNS 不解析），开着入口只会让用户白等超时后看到报错，所以默认关掉：前端只渲染「国内」一组芯片，后端遇到海外链接 20 毫秒内直接回 `UNSUPPORTED` 并说明原因。拿到可用代理或换到海外节点后，设一个环境变量就能整体开回来，不用改代码（见第 5 节）。

## 界面预览

| 首页（国内 5 个平台） | 解析结果 |
| --- | --- |
| ![首页](docs/preview-home.png) | ![解析结果](docs/preview-desktop.png) |

移动端（iPhone 13，390×844）：

![](docs/preview-mobile.png)

手机上单独走过一轮适配：输入框字号 16px 起（iOS 聚焦时不会再整体放大页面）、所有可点区域 ≥40px、平台芯片的「国内」标签独占一行、下载资源行改成「信息在上 / 按钮撑满一行」、「下载」用实心渐变拉开主次、封面用 4:3 兼顾快手抖音的竖屏作品、四个导航项收进页脚（`safe-area-inset-bottom` 已留）。

---

## 1. 支持平台

| 平台 | 支持的链接 | 输出 | 实测状态 |
| --- | --- | --- | --- |
| 哔哩哔哩 | `BV号`、`av号`、`b23.tv` 短链、`?p=` 分P | 整段 mp4（免合并）或 DASH 视频轨 + 音频轨 | ✅ 已在本机跑通：自动领 `buvid3` 绕过 WAF 412，实测输出 720P 整段 mp4，下载代理校验通过（206 + `ftypisom`） |
| 抖音 | `v.douyin.com` 短链、`/video/`、`/note/`、整段分享文案 | 多档无水印 mp4 / 图文原图 | ⚠️ 解析链路完整，但机房 IP 触发 Argus 签名校验，需 `DOUYIN_COOKIE` 或备用通道 |
| 快手 | `v.kuaishou.com` 短链、`/short-video/`、`/photo/` | 按分辨率列出的无水印 mp4 | ⚠️ 机房 IP 会弹反爬验证码（`ANTICRAWL`），需 `KUAISHOU_COOKIE` |
| 小红书 | `xhslink.com`、`/explore/` | 无水印视频或图文原图 | ⚠️ 需要 `XHS_COOKIE` |
| 微博 | 正文页、`t.cn`、`/tv/show/` | 高清 / 标清 mp4、配图 | ⚠️ 公开接口，部分内容需 `WEIBO_COOKIE` |
| YouTube | `watch?v=`、`youtu.be`、`shorts`、`live`、播放列表 | 单文件 mp4 + 1080P 以上分离轨、音频轨 | ⏸ 已下线：代码与兜底齐全，本机出网被代理拦截（503），端到端跑不通 |
| Facebook | 视频页、`fb.watch`、Reels | sd/hd mp4 | ⏸ 已下线：同上，且公开视频常需登录 Cookie |
| Instagram | 帖文、Reels、IGTV | mp4 | ⏸ 已下线：同上，且需 `YTDLP_COOKIES_FILE` |
| X / Twitter | 推文视频卡片 | 多档 mp4 / m3u8 已过滤成直链 | ⏸ 已下线：同上 |
| TikTok | `@user/video/ID`、短链 | 无水印 mp4 | ⏸ 已下线：同上 |
| Vimeo | `vimeo.com/ID`、播放器页 | 多档 mp4 | ⏸ 已下线：同上 |
| 其他站点 | 任意视频页 | 读取页面 `og:video` / `<video src>` | ✅ 通用兜底，能读到就返回 |

> 表格里「实测状态」是按真实请求跑出来的，没有粉饰：**B 站已经跑通；抖音、快手在机房 IP 上会被签名/验证码拦住**，这是网络出口问题而非代码问题——同类站点在同样出口下也一样。解决办法见第 5 节。
>
> 海外 6 个平台标「⏸ 已下线」＝入口已关闭但代码在仓库里，`NEXT_PUBLIC_ENABLE_INTL=1` 重新部署即恢复；关掉前它们的真实失败原因是服务器出口不可达。

## 2. 功能特性

- **无水印原画质**：抖音把 `playwm` 换成 `play`，快手取 `manifest` 里的原始 `photoUrl`，B 站直取 DASH 轨道 CDN 地址。
- **多清晰度可选**：抖音按 `bit_rate` 码率档位、快手按 `adaptationSet` 分辨率、B 站按 quality id（8K→240P）逐条列出。
- **服务端下载代理**：`/api/download` 带上平台 Referer 转发，解决跨域与防盗链，支持 `Range` 断点续传，并只放行各平台 CDN 域名（防 SSRF）。
- **图文作品**：抖音图文、小红书笔记会列出每张原图，单张可下载。
- **链接容错**：整段分享文案（「7.68 复制打开抖音…」）直接粘贴也能识别。
- **不落盘**：解析结果只在内存缓存 60 秒，视频流式转发，服务器不留文件。
- **限流与防刷**：单 IP 每分钟 20 次，超出返回 429。

## 3. 目录结构

```
vidparse/
├── app/
│   ├── page.tsx              # 首页（Hero / 特性 / 三步 / FAQ）
│   ├── layout.tsx            # SEO metadata
│   ├── globals.css           # 全站样式（暗色主题，无 UI 依赖）
│   └── api/
│       ├── parse/route.ts    # 解析接口：GET / POST
│       ├── download/route.ts # 下载代理：白名单 + 限流外流式转发
│       └── health/route.ts   # 平台与凭证状态
├── components/Parser.tsx     # 客户端解析交互（粘贴、结果卡、历史）
├── lib/
│   ├── types.ts              # 统一数据结构 ParseResult / MediaVariant
│   ├── platform.ts           # 平台识别、链接提取、Referer 映射
│   ├── http.ts               # 超时 fetch、JSON 抓取、括号配对解析
│   ├── format.ts             # 时长 / 体积 / 文件名格式化
│   ├── cache.ts              # 60 秒 TTL 内存缓存
│   ├── ratelimit.ts          # 滑动窗口限流
│   ├── thirdparty.ts         # 第三方聚合解析兜底
│   └── parsers/
│       ├── index.ts          # 平台分发 + 失败兜底
│       ├── douyin.ts         # _ROUTER_DATA → bit_rate 映射
│       ├── kuaishou.ts       # __APOLLO_STATE__ → manifest 映射
│       ├── bilibili.ts       # view + playurl(DASH) 映射
│       ├── xiaohongshu.ts    # __INITIAL_STATE__（容错 JSON）
│       ├── weibo.ts          # ajax/statuses/show
│       ├── ytdlp.ts          # 海外平台引擎：fork yt-dlp、格式映射、错误码归一
│       ├── youtube.ts        # YouTube 专用：ID 提取 + yt-dlp + Piped/Invidious 兜底
│       ├── generic.ts        # og:video 兜底
│       └── shared.ts         # 去重 / 清晰度标签 / 扩展名推断
├── tests/                    # vitest：58 个用例
├── scripts/smoke.mjs         # 线上逐平台连通性自检
├── Dockerfile
└── .env.example
```

## 4. 快速开始

```bash
npm install
cp .env.example .env.local     # 按需填写 Cookie / 备用通道
npm run dev                    # http://localhost:3000
```

生产：

```bash
npm run build
npm run start                  # 或 node .next/standalone/server.js
```

自检与测试：

```bash
npm test                       # 58 个单元测试
npm run typecheck
npm run smoke                  # 逐平台打真实请求，打印成功率
BASE=https://your.site npm run smoke
```

## 5. 环境变量

| 变量 | 说明 |
| --- | --- |
| `DOUYIN_COOKIE` | 抖音登录 Cookie，绕过 Argus 签名校验的关键 |
| `KUAISHOU_COOKIE` | 快手登录 Cookie；不填会自动生成 `did` |
| `BILIBILI_COOKIE` | B 站 Cookie，解锁 1080P+/4K（不填只有 480P） |
| `XHS_COOKIE` / `WEIBO_COOKIE` | 小红书 / 微博登录态 |
| `NEXT_PUBLIC_ENABLE_INTL` | 海外平台总开关，默认 `0`（关闭）。改成 `1` 并重新 build 即恢复 YouTube 等 6 个平台 |
| `YTDLP_PATH` | yt-dlp 可执行文件路径，默认从 PATH 找 |
| `YTDLP_COOKIES_FILE` | `cookies.txt` 路径，Facebook / Instagram / YouTube 登录态都靠它 |
| `YTDLP_PROXY` | 走代理拉取海外平台，例如 `http://127.0.0.1:7890` |
| `YTDLP_EXTRA_ARGS` | 追加参数，如 `--extractor-args youtube:player_client=web_safari,android` |
| `YOUTUBE_API_INSTANCES` | YouTube 兜底实例（Piped / Invidious，逗号分隔） |
| `PARSE_API_URL` | 第三方聚合解析兜底，支持 `{url}` 占位符 |
| `PARSE_API_KEY` | 兜底通道的 Bearer Token |
| `ALLOW_ANY_HOST` | `true` 时下载代理放行任意域名（默认关闭） |
| `CACHE_TTL` | 解析结果缓存秒数，默认 60 |

### 拿 Cookie 的正确姿势

1. 浏览器登录对应平台；
2. F12 → Network → 任意一个 XHR 请求 → 复制请求头里的 `Cookie` 整段；
3. 粘贴到 `.env.local` 对应变量，重启服务。

`PARSE_API_URL` 期望的返回结构（适配大多数聚合服务）：

```json
{ "code": 0, "data": { "title": "标题", "cover": "https://...", "url": "https://...",
  "variants": [{ "label": "1080P", "url": "https://..." }] } }
```

### 海外平台：先确认出网，再打开开关

这套代码默认不对外提供海外平台（`NEXT_PUBLIC_ENABLE_INTL` 未设置即关闭）。确认下面两步都过了再开：

```bash
curl -sI -m 8 https://www.youtube.com | head -1   # 必须是 200/3xx，503 或空就是出口不通
yt-dlp --proxy http://127.0.0.1:7890 -J "https://youtu.be/dQw4w9WgXcQ" >/dev/null && echo OK
```

两步都通，再把 `NEXT_PUBLIC_ENABLE_INTL=1` 写进环境变量重新 `npm run build`；此时前端会重新出现「国内 / 海外」两组芯片，`/api/health` 里的 `features.intlPlatforms` 也会变 `true`。

#### 引擎本身：装好 yt-dlp 即可

```bash
pipx install yt-dlp      # 或 pip install -U yt-dlp / brew install yt-dlp / apk add yt-dlp
yt-dlp --version         # 装好后 /api/health 的 engines.ytdlp 会显示版本号
yt-dlp -U                # 平台接口常变，定期升级能少踩坑
```

Docker 镜像里已经装好了。装完 YouTube / Facebook / Instagram / X / TikTok / Vimeo 自动生效，无需额外配置。

遇到机器人校验或「需要登录」时，再补一份 cookies：

```bash
# 浏览器装 "Get cookies.txt LOCALLY" 扩展 → 登录后导出 youtube.com / facebook.com
YTDLP_COOKIES_FILE=/etc/vidparse/cookies.txt
```

机房直连不通就加代理，这是国内服务器跑海外平台的关键一步：

```bash
YTDLP_PROXY=http://127.0.0.1:7890
```

## 6. API

### `POST /api/parse`

```bash
curl -X POST http://localhost:3000/api/parse \
  -H 'Content-Type: application/json' \
  -d '{"url":"https://www.bilibili.com/video/BV1GJ411x7h7"}'
```

也支持 `GET /api/parse?url=...`，方便浏览器直接调。

成功：

```json
{
  "ok": true,
  "cached": false,
  "data": {
    "platform": "bilibili",
    "id": "BV1GJ411x7h7",
    "title": "视频标题",
    "cover": "https://i0.hdslb.com/...",
    "author": { "name": "UP主", "avatar": "https://..." },
    "duration": 300,
    "stats": [{ "label": "播放", "value": "10000" }],
    "variants": [
      { "id": "v-80", "kind": "video", "label": "1080P 视频轨", "ext": "m4s", "url": "https://...", "needsMerge": true },
      { "id": "audio", "kind": "audio", "label": "音频轨", "ext": "m4s", "url": "https://...", "needsMerge": true }
    ],
    "sourceUrl": "https://www.bilibili.com/video/BV1GJ411x7h7",
    "parsedAt": "2026-12-14T16:00:00.000Z",
    "notes": ["B 站高清为 DASH 音视频分离流，下载后需用 ffmpeg 合并成一个 mp4"]
  }
}
```

失败：

```json
{ "ok": false, "error": { "code": "PROTECTED", "message": "…" } }
```

错误码：`INVALID_URL` 400 · `UNSUPPORTED` 422 · `RESOLVE_FAILED` 422 · `NOT_FOUND` 404 · `PROTECTED` 403 · `UPSTREAM` 502 · `TIMEOUT` 504 · `RATE_LIMITED` 429。

### `GET /api/download?u=<base64url>&name=<文件名>&p=<平台>`

前端通过它下载：`u` 是直链的 base64url 编码，`p` 决定 Referer。只放行白名单 CDN，非白名单返回 403。

### `GET /api/health`

返回平台列表与各凭证是否已配置，可做监控探针。

## 7. 解析原理（想自己加平台看这节）

所有解析器都实现同一个签名：`(url: string) => Promise<ParseResult>`，然后在 `lib/parsers/index.ts` 注册到 `PARSERS`。

- **抖音**：短链 302 → 提取 `aweme_id` → 抓分享页取 `window._ROUTER_DATA` → 深度查找 `item_list[0]`；`video.bit_rate[]` 给多清晰度，`play_addr` 的 `playwm` 替换成 `play` 得无水印。取不到时回退旧版 `iteminfo` 接口。
- **快手**：短链还原 → 抓 `/short-video/<id>` → 括号配对解析 `window.__APOLLO_STATE__`（兼容 `JSON.parse("...")` 转义形态）→ `VisionVideoDetailPhoto:<id>.manifest` 里的 `adaptationSet.representation[]`。
- **B 站**：`x/web-interface/view` 拿 `cid` → 先用官方 `finger/spi` 领匿名 `buvid3/buvid4` 设备指纹（这一步是绕过 412 的关键，已内置，无需配置）→ `x/player/playurl`。配置了 Cookie 走 DASH（多清晰度 + 需合并），没配置走 `fnval=0` 的整段 mp4（720P 以内，免合并）。遇到 `412` / `code=-352` 会自动换一次指纹重试。
- **小红书**：`__INITIAL_STATE__` 含裸 `undefined`，先宽松 JSON 解析再深度找 `noteId` 节点。
- **微博**：`ajax/statuses/show?id=<mid>`，优先 `stream_url_hd`。
- **海外平台**：统一 `fork yt-dlp -J` 拿元信息 JSON，再把 `formats` 映射成统一结构——含音轨的单文件优先列出，比单文件更清晰的分离轨补在后面（标 `needsMerge`），最后附一条码率最高的音频。m3u8 清单会被过滤掉，只留可直下的 http(s) 地址。YouTube 额外挂了 Piped / Invidious 公共实例兜底：yt-dlp 被风控时自动切换到实例 API。

加一个新平台只需三步：新建 `lib/parsers/<name>.ts` 实现映射 → 在 `lib/platform.ts` 加域名规则与 Referer → 在 `PARSERS` 注册，并给 `ALLOWED_HOSTS` 补 CDN 域名。

## 8. 部署

**Vercel**：直接导入仓库，环境变量在项目设置里加。注意函数默认超时 10s，解析慢时可调 `maxDuration`。

**Docker**：

```bash
docker build -t vidparse .
docker run -p 3000:3000 --env-file .env.local vidparse
```

**裸机**：`npm run build && node .next/standalone/server.js`（需同时拷 `.next/static` 与 `public`）。

> 机房选择建议：香港/新加坡节点对抖音、B 站的直链获取成功率明显高于国内机房；有条件的可以在边缘做多出口轮换。

## 9. 已知限制

1. 抖音、快手的签名/风控按 IP + 频次判定，请求量一上来必然需要 Cookie 或备用通道，两条路径代码里都留好了。
2. B 站高清是 DASH 分离流，浏览器端不做 ffmpeg 合并（避免引入 wasm 体积），而是提示用户用 ffmpeg 合并，或直接下整段 mp4。
3. 直链是带时效的（通常几小时），过期后重新解析即可，所以缓存只保留 60 秒。
4. 解析依赖平台页面结构，平台改版需要跟进维护映射层——这也是这类站点的常态。
5. 海外平台需要服务器能自由出网。机房直连 YouTube / Facebook 常被 503 或机器人校验拦截，解决方案是 `YTDLP_PROXY` 或部署到海外节点；`/api/health` 会暴露 `engines.ytdlp` 便于监控。
6. yt-dlp 是外部进程，**Vercel / Netlify 这类无状态 Serverless 跑不了**，那类环境只能走 `PARSE_API_URL`；VPS、Docker、Railway、Fly.io 都正常。

## 10. 合规声明

本项目是技术演示，用于**个人学习、内容备份与自有素材管理**。请遵守各平台用户协议与《著作权法》，不要用于批量抓取、二次分发或商业牟利。上线运营前请自行评估所在地区的合规要求，并在站点显著位置保留免责声明。
