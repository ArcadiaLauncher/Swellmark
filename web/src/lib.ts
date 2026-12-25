import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

// --- Requests ---
export class ApiError extends Error { constructor(public code: string, message: string) { super(message) } }
export async function api<T>(path: string, init: RequestInit & { json?: unknown } = {}): Promise<T> {
  const { json, ...rest } = init
  let res: Response
  try {
    res = await fetch(path, json === undefined ? rest : { method: 'POST', ...rest, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(json) })
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e
    throw new ApiError('app_closed', 'Swellmark has stopped. Close it, open it again and try once more.')
  }
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(data?.error?.code ?? 'server', data?.error?.message ?? 'Something went wrong.')
  return data as T
}
export function useApi<T>(path: string | null) {
  const [state, set] = useState<{ path: string | null; data?: T; error?: ApiError; loading: boolean }>({ path, loading: path !== null })
  const [tick, setTick] = useState(0)
  useEffect(() => {
    if (path === null) { set({ path, loading: false }); return }
    const stop = new AbortController()
    set((s) => ({ path, data: s.path === path ? s.data : undefined, loading: true }))
    api<T>(path, { signal: stop.signal }).then(
      (data) => set({ path, data, loading: false }),
      (error) => { if (!stop.signal.aborted) set({ path, error, loading: false }) },
    )
    return () => stop.abort()
  }, [path, tick])
  const reload = useCallback(() => setTick((t) => t + 1), [])
  return { ...(state.path === path ? state : { data: undefined, error: undefined, loading: path !== null }), reload }
}
/** Runs one action at a time and keeps its error for the screen. */
export function useAction<A extends unknown[]>(fn: (...a: A) => Promise<void>) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const ref = useRef(fn)
  ref.current = fn
  const run = useCallback(async (...a: A) => {
    setBusy(true); setError(null)
    try { await ref.current(...a) } catch (e) { setError(e as ApiError) } finally { setBusy(false) }
  }, [])
  return { run, busy, error }
}

// --- Address bar ---
const listeners = new Set<() => void>()
const subscribe = (f: () => void) => { listeners.add(f); window.addEventListener('popstate', f); return () => { listeners.delete(f); window.removeEventListener('popstate', f) } }
export function go(to: string, replace = false) {
  if (to === location.pathname + location.search) return
  history[replace ? 'replaceState' : 'pushState'](null, '', to)
  if (!replace) window.scrollTo(0, 0)
  listeners.forEach((f) => f())
}
export const useUrl = () => new URL(useSyncExternalStore(subscribe, () => location.href))

// --- Numbers and dates ---
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 })
export const n = (x: number | null | undefined) => (x === null || x === undefined ? 'Hidden' : Math.abs(x) < 1000 ? String(Math.round(x)) : compact.format(x))
export const full = (x: number) => Math.round(x).toLocaleString('en-US')
export const times = (x: number) => `${x >= 10 ? Math.round(x) : x.toFixed(1)}x`
export const pct = (x: number, d = 0) => `${x.toFixed(d)}%`
export function ago(iso: string) {
  const h = (Date.now() - Date.parse(iso)) / 3_600_000
  if (h < 1) return 'under an hour ago'
  const [v, u] = h < 48 ? [h, 'hour'] : h < 24 * 60 ? [h / 24, 'day'] : h < 24 * 730 ? [h / 730, 'month'] : [h / 8766, 'year']
  return `${Math.floor(v)} ${u}${Math.floor(v) === 1 ? '' : 's'} ago`
}
export const clock = (s: number) => { const p = (x: number) => String(x).padStart(2, '0'); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = Math.round(s % 60); return h ? `${h}:${p(m)}:${p(r)}` : `${m}:${p(r)}` }
export const bytes = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(2)} GB` : b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
export const videoPath = (id: string) => `/video/${encodeURIComponent(id)}`
export const channelPath = (id: string) => `/channel/${encodeURIComponent(id)}`
/** TikTok gives apps no search, so results open on TikTok itself. */
export const tiktokSearch = (q: string) => `https://www.tiktok.com/search/video?${new URLSearchParams({ q })}`
/** TikToks open on TikTok, since Swellmark has a scorecard page only for YouTube videos. */
export const outsideUrl = (v: object) => ('url' in v && typeof v.url === 'string' ? v.url : null)
export const isSample = (id: string) => id.startsWith('demo-')
