'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  VISIBLE_PLATFORM_GROUPS,
  VISIBLE_PLATFORM_RULES,
  detectPlatform,
  extractUrl,
  isPlatformEnabled,
  platformMeta,
} from '@/lib/platform'
import { ENABLE_INTL_PLATFORMS, INTL_DISABLED_MESSAGE } from '@/lib/features'
import { formatCount, formatDuration, formatSize, safeFileName } from '@/lib/format'
import type { ParseResult, Platform } from '@/lib/types'

interface HistoryItem {
  url: string
  title: string
  platform: Platform
}

const HISTORY_KEY = 'vidparse:history'
const SAMPLE = 'https://v.kuaishou.com/KZQGLeb1'

/** 浏览器端 base64url，交给 /api/download 解码 */
function encodeTarget(url: string): string {
  const bytes = new TextEncoder().encode(url)
  let binary = ''
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte)
  })
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function downloadHref(variant: { url: string; ext: string }, result: ParseResult, suffix = ''): string {
  const name = safeFileName(result.title, variant.ext, suffix)
  return `/api/download?u=${encodeTarget(variant.url)}&name=${encodeURIComponent(name)}&p=${result.platform}`
}

export default function Parser() {
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [result, setResult] = useState<ParseResult | null>(null)
  const [error, setError] = useState<{ message: string; detail?: string } | null>(null)
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [toast, setToast] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY)
      if (raw) setHistory(JSON.parse(raw) as HistoryItem[])
    } catch {
      /* 忽略损坏的本地记录 */
    }
  }, [])

  const detected = useMemo(() => {
    const url = extractUrl(input)
    if (!url) return null
    const platform = detectPlatform(url)
    return platform === 'generic' ? null : platform
  }, [input])

  const activeMeta = detected ? platformMeta(detected) : null

  const pushHistory = useCallback((item: HistoryItem) => {
    setHistory((prev) => {
      const next = [item, ...prev.filter((entry) => entry.url !== item.url)].slice(0, 5)
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next))
      } catch {
        /* 隐私模式下可能写不进去 */
      }
      return next
    })
  }, [])

  async function runParse(raw?: string) {
    const text = (raw ?? input).trim()
    if (!text) {
      setError({ message: '先粘贴一条视频分享链接' })
      return
    }
    if (raw) setInput(raw)

    setLoading(true)
    setError(null)
    setResult(null)
    setToast('')

    try {
      const res = await fetch('/api/parse', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: text }),
      })
      const payload = (await res.json()) as
        | { ok: true; data: ParseResult }
        | { ok: false; error: { message: string; detail?: string } }

      if (!res.ok || !payload.ok) {
        const message = 'error' in payload ? payload.error.message : '解析失败'
        const detail = 'error' in payload ? payload.error.detail : undefined
        setError({ message, detail })
        return
      }

      setResult(payload.data)
      pushHistory({ url: payload.data.sourceUrl, title: payload.data.title, platform: payload.data.platform })
    } catch {
      setError({ message: '网络异常，请检查连接后重试' })
    } finally {
      setLoading(false)
    }
  }

  const clearInput = useCallback(() => {
    setInput('')
    setError(null)
    setResult(null)
    setToast('')
    inputRef.current?.focus()
  }, [])

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText()
      if (text) {
        setInput(text)
        setError(null)
      }
    } catch {
      setToast('浏览器不允许读取剪贴板，请手动粘贴')
    }
  }

  async function copyLink(url: string) {
    try {
      await navigator.clipboard.writeText(url)
      setToast('直链已复制，可粘贴到下载工具使用')
    } catch {
      setToast('复制失败，请手动选择链接')
    }
  }

  const videoVariants = result?.variants.filter((variant) => variant.kind !== 'image') ?? []
  const imageVariants = result?.variants.filter((variant) => variant.kind === 'image') ?? []
  const showImageGrid = Boolean(result?.images?.length)

  return (
    <section className="panel" id="parse">
      <div className="parse-box">
        <div className="paste-wrap">
          <input
            ref={inputRef}
            type="text"
            value={input}
            onChange={(event) => {
              setInput(event.target.value)
              if (error) setError(null)
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.nativeEvent.isComposing) void runParse()
            }}
            placeholder="粘贴分享链接或整段文案"
            spellCheck={false}
            aria-label="视频链接"
          />
          {input ? (
            <button type="button" className="clear-btn" onClick={clearInput} aria-label="清空输入" title="清空">
              <svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true">
                <path
                  d="M6 6l12 12M18 6L6 18"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </button>
          ) : null}
          <button type="button" className="icon-btn" onClick={pasteFromClipboard}>
            粘贴
          </button>
        </div>

        <div className="parse-actions">
          <button className="btn-primary" type="button" onClick={() => runParse()} disabled={loading}>
            {loading ? '正在解析…' : '开始解析'}
          </button>
          <button
            type="button"
            className="btn-ghost"
            onClick={() => {
              setInput(SAMPLE)
              void runParse(SAMPLE)
            }}
          >
            试试示例
          </button>
        </div>
      </div>

      <div className="chip-groups">
        {VISIBLE_PLATFORM_GROUPS.map((group) => (
          <div className="chip-group" key={group.key}>
            <span className="chip-group-label">{group.label}</span>
            <div className="chips">
              {VISIBLE_PLATFORM_RULES.filter((rule) => rule.group === group.key).map((rule) => (
                <span key={rule.platform} className="chip" data-active={detected === rule.platform}>
                  <i
                    className="dot"
                    style={{ color: rule.color, background: detected === rule.platform ? rule.color : undefined }}
                  />
                  {rule.name}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>

      <p className="hint">
        {activeMeta
          ? `已识别为「${activeMeta.name}」，${activeMeta.hint}`
          : ENABLE_INTL_PLATFORMS
            ? `支持国内外 ${VISIBLE_PLATFORM_RULES.length} 个平台，未识别的站点会尝试通用解析；海外平台由 yt-dlp 引擎处理`
            : `支持国内 ${VISIBLE_PLATFORM_RULES.length} 个平台，未识别的站点会尝试通用解析；海外平台暂未开放`}
      </p>

      {!ENABLE_INTL_PLATFORMS && detected && !isPlatformEnabled(detected) && (
        <p className="hint" style={{ color: 'var(--danger)' }}>
          {INTL_DISABLED_MESSAGE}
        </p>
      )}

      {toast && <p className="hint" style={{ color: 'var(--ok)' }}>{toast}</p>}

      {history.length > 0 && (
        <div className="history">
          <span>最近：</span>
          {history.map((item) => (
            <button key={item.url} type="button" title={item.url} onClick={() => runParse(item.url)}>
              {platformMeta(item.platform).name} · {item.title.slice(0, 16)}
            </button>
          ))}
        </div>
      )}

      {loading && (
        <div className="skeleton">
          <div className="sk-block" style={{ aspectRatio: '16 / 9' }} />
          <div style={{ display: 'grid', gap: 12, alignContent: 'start' }}>
            <div className="sk-block" style={{ height: 22, width: '76%' }} />
            <div className="sk-block" style={{ height: 14, width: '42%' }} />
            <div className="sk-block" style={{ height: 14, width: '60%' }} />
            <div className="sk-block" style={{ height: 44, marginTop: 12 }} />
          </div>
        </div>
      )}

      {error && (
        <div className="error">
          <b>解析失败：</b>
          {error.message}
          {error.detail && (
            <>
              <br />
              <span style={{ color: 'var(--faint)', fontSize: 12 }}>{error.detail}</span>
            </>
          )}
        </div>
      )}

      {result && (
        <article className="result">
          <div className="result-head">
            <div className="cover">
              {/* 平台封面来自第三方 CDN，直接 img 引用避免 next/image 域名白名单 */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              {result.cover ? (
                <img
                  src={result.cover}
                  alt={result.title}
                  referrerPolicy="no-referrer"
                  onError={(event) => {
                    event.currentTarget.style.visibility = 'hidden'
                  }}
                />
              ) : null}
              {result.duration ? <span className="duration">{formatDuration(result.duration)}</span> : null}
            </div>

            <div className="result-info">
              <h2>{result.title}</h2>
              <div className="meta-row">
                <span className="badge" data-platform={result.platform}>
                  {platformMeta(result.platform).name}
                </span>
                {result.author?.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    className="avatar"
                    src={result.author.avatar}
                    alt=""
                    referrerPolicy="no-referrer"
                    onError={(event) => {
                      event.currentTarget.style.display = 'none'
                    }}
                  />
                ) : null}
                {result.author?.name && result.author.name !== '未知作者' ? <span>{result.author.name}</span> : null}
                {result.images?.length ? <span>· {result.images.length} 张图</span> : null}
              </div>

              {(result.stats ?? []).some((stat) => Number(stat.value) > 0) ? (
                <div className="stats">
                  {result.stats?.filter((stat) => Number(stat.value) > 0).map((stat) => (
                    <span key={stat.label}>
                      {stat.label}
                      <b>{formatCount(stat.value)}</b>
                    </span>
                  ))}
                </div>
              ) : null}
            </div>
          </div>

          {videoVariants.length > 0 && (
            <>
              <div className="section-title">可下载资源</div>
              {videoVariants.map((variant) => (
                <div className="variant" key={variant.id}>
                  <div className="variant-main">
                    <span className="variant-label">
                      {variant.label}
                      {variant.needsMerge ? <span className="merge-flag">需合并</span> : null}
                    </span>
                    {variant.detail ? <span className="variant-detail">{variant.detail}</span> : null}
                  </div>
                  <div className="variant-actions">
                    {variant.size ? <span className="variant-size">{formatSize(variant.size)}</span> : null}
                    <button type="button" className="mini-btn" onClick={() => copyLink(variant.url)}>
                      复制直链
                    </button>
                    <a className="mini-btn primary" href={downloadHref(variant, result)}>
                      下载
                    </a>
                  </div>
                </div>
              ))}
            </>
          )}

          {showImageGrid && result.images && (
            <>
              <div className="section-title">图文原图（{result.images.length}）</div>
              <div className="image-grid">
                {result.images.map((image, index) => {
                  const variant = imageVariants[index] ?? { url: image, ext: 'jpg' }
                  return (
                    <figure key={`${image.slice(-24)}-${index}`}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={image}
                        alt={`图 ${index + 1}`}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.style.opacity = '0.25'
                        }}
                      />
                      <a href={downloadHref({ url: variant.url, ext: variant.ext }, result, `-${index + 1}`)}>
                        下载
                      </a>
                    </figure>
                  )
                })}
              </div>
            </>
          )}

          {result.notes?.length ? (
            <div className="notes">
              <ul>
                {result.notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            </div>
          ) : null}
        </article>
      )}
    </section>
  )
}
