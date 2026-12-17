/**
 * 极简内存限流。单机部署够用；多实例部署请换成 Redis。
 */
const buckets = new Map<string, number[]>()

export interface RateLimitResult {
  allowed: boolean
  remaining: number
  retryAfter: number
}

export function rateLimit(
  key: string,
  limit = 20,
  windowMs = 60_000,
): RateLimitResult {
  const now = Date.now()
  const hits = (buckets.get(key) ?? []).filter((time) => now - time < windowMs)

  if (hits.length >= limit) {
    const retryAfter = Math.ceil((windowMs - (now - hits[0])) / 1000)
    buckets.set(key, hits)
    return { allowed: false, remaining: 0, retryAfter: Math.max(retryAfter, 1) }
  }

  hits.push(now)
  buckets.set(key, hits)

  if (buckets.size > 5_000) {
    for (const [bucketKey, times] of buckets) {
      if (!times.length || now - times[times.length - 1] > windowMs) buckets.delete(bucketKey)
    }
  }

  return { allowed: true, remaining: limit - hits.length, retryAfter: 0 }
}
