/**
 * 功能开关。
 *
 * 海外平台（YouTube / Facebook / Instagram / X / TikTok / Vimeo）的代码是完整的，
 * 但我们的机房出口有白名单代理，这些域名一律 503 / DNS 不解析，
 * 线上开着只会让用户点了之后看到报错。所以默认关闭：
 *   - 前端只渲染「国内」一组平台芯片；
 *   - 后端遇到海外链接直接回 UNSUPPORTED，附带说明，不再白等 20 秒超时。
 *
 * 哪天有了可用代理（或把服务挪到海外节点），设 NEXT_PUBLIC_ENABLE_INTL=1 重新 build，
 * 前端芯片、解析分发、健康检查里的引擎状态会一起恢复，不用改代码。
 */
export const ENABLE_INTL_PLATFORMS = process.env.NEXT_PUBLIC_ENABLE_INTL === '1'

/** 海外平台被关闭时给用户的统一说明 */
export const INTL_DISABLED_MESSAGE =
  '海外平台（YouTube / Facebook / Instagram / X / TikTok / Vimeo）暂时下线：当前服务器网络无法直连这些站点，解析必然失败。国内平台的解析不受影响。'
