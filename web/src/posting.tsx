// The parts the YouTube and TikTok posting pages share. YouTube is posted to directly, TikTok through Buffer.
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { blockedAsSpam, nextPiece } from '../../shared/metrics.ts'
import type { Post, PostAccount, PostSite, YouTubeDetails } from '../../shared/types.ts'
import { ago, api, ApiError, useAction, useApi } from './lib.ts'
import { Copy, FileDrop, Link, Loading, Problem, Section, useStatus } from './ui.tsx'

const NAME = { youtube: 'YouTube', tiktok: 'TikTok' }
export const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })
const waiting = (r: Post) => r.status === 'posting' || r.status === 'publishing'
const later = (r: Post) => r.at !== null && Date.parse(r.at) > Date.now()

export function usePosting(site: PostSite) {
  const { status: { buffer } } = useStatus()
  const configured = site === 'youtube' || buffer.configured
  const past = useApi<Post[]>(`/api/posts?site=${site}`)
  const [fresh, setFresh] = useState(0)
  const accounts = useApi<PostAccount[]>(configured ? `/api/post-accounts?site=${site}${fresh ? `&fresh=1&n=${fresh}` : ''}` : null)
  const [picked, setPicked] = useState('')
  const to = accounts.data?.find((a) => a.id === picked) ?? (accounts.data?.length === 1 ? accounts.data[0] : undefined)
  const [file, setFile] = useState<File | null>(null)
  const [live, setLive] = useState<Post | null>(null)
  const stop = useRef(false)
  useEffect(() => { stop.current = false; return () => { stop.current = true } }, [])
  const send = useAction(async (what: { text: string; at?: string; youtube?: YouTubeDetails }) => {
    const f = file!
    let rec: Post | null = null
    try {
      rec = await api<Post>('/api/posts', { json: { site, name: f.name, size: f.size, account: to!.id, ...what } })
      setLive(rec)
      for (let misses = 0; rec.status === 'uploading' && !stop.current;) {
        const [from, end] = nextPiece(rec)
        try { rec = await api<Post>(`/api/posts/${rec.id}?start=${from}`, { method: 'PUT', body: f.slice(from, end) }); setLive(rec); misses = 0 } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'offline' || ++misses > 5) throw e
          await new Promise((r) => setTimeout(r, 1000 * 2 ** misses))
        }
      }
      if (rec.status !== 'uploading') setFile(null) // so the same video is not posted twice by accident
      // Checks count toward Buffer's and YouTube's limits, so they are spread out.
      for (let i = 0; waiting(rec) && !later(rec) && i < 40 && !stop.current; i++) {
        await new Promise((r) => setTimeout(r, 10_000))
        rec = await api<Post>(`/api/posts/${rec.id}`); setLive(rec)
      }
      if (rec.status === 'failed') throw new ApiError('failed', rec.error ?? 'The video was not posted.')
    } catch (e) {
      setLive(null)
      if (rec?.direct && rec.status === 'uploading' && nextPiece(rec)[1] === rec.size) { setFile(null); throw new ApiError('unsure', 'The connection dropped at the very end, so YouTube may already have the video. Wait 5 minutes, then press Check under Recent posts before you post it again.') }
      throw e
    } finally { past.reload() }
  })
  const check = useAction(async (id: string) => { await api(`/api/posts/${id}`); past.reload() })
  const uploading = live?.status === 'uploading'
  useEffect(() => {
    if (!uploading) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])
  const missing = [!file && 'choose a video', !to && 'choose the account', to && !to.ready && (site === 'youtube' ? 'sign in with Google again' : 'connect the account again in Buffer')].filter(Boolean) as string[]
  return { site, configured, past, accounts, again: () => setFresh((n) => n + 1), picked, setPicked, to, file, choose: (f: File) => { setFile(f); setLive(null) }, live, uploading, send, check, missing }
}
type Posting = ReturnType<typeof usePosting>

/** Shows what is still to set up, or the page's own form. */
export function Ready({ p, children }: { p: Posting; children: ReactNode }) {
  const site = NAME[p.site], { status: { google } } = useStatus()
  if (!p.configured) return <><p>Swellmark posts to {site} through Buffer, a service with a free plan. Set it up once, then post from here.</p><Link className="button primary" to="/settings#buffer">Set up posting</Link></>
  if (p.accounts.error) return <Problem error={p.accounts.error} retry={p.again} />
  if (!p.accounts.data) return <Loading rows={2} />
  if (p.site === 'youtube') {
    if (p.accounts.data[0]?.ready) return <>{children}</>
    return <><p>{p.accounts.data.length ? 'Your Google sign-in only lets Swellmark read your numbers. Sign in once more and tick every box, so it can post to your channel too.' : 'Sign in with the Google account that owns your channel, and tick every box.'}</p>
      <div className="actions">{google.configured ? <a className="button primary" href="/auth/google">Sign in with Google</a> : <Link className="button primary" to="/settings#youtube">Set up YouTube</Link>}<button className="button" onClick={p.again}>Check again</button></div></>
  }
  if (!p.accounts.data.length) return <><p>Buffer has no {site} account yet. Connect yours there, then check again.</p><div className="actions"><a className="button primary" href="https://publish.buffer.com/" target="_blank" rel="noreferrer">Open Buffer <ArrowUpRight aria-hidden /></a><button className="button" onClick={p.again}>Check again</button></div></>
  return <>{children}</>
}
export function VideoBox({ p, onFile }: { p: Posting; onFile?: (f: File) => void }) {
  return <FileDrop label="Choose your video" note={`MP4, MOV, M4V, AVI or WebM${p.site === 'tiktok' ? ', up to 1 GB' : ''}`} accept="video/mp4,video/quicktime,video/webm,.mov,.m4v,.avi" file={p.file} onFile={(f) => { p.choose(f); onFile?.(f) }} />
}
export function AccountBox({ p }: { p: Posting }) {
  if ((p.accounts.data?.length ?? 0) < 2) return null
  return <label>{NAME[p.site]} account<select value={p.picked} onChange={(e) => p.setPicked(e.target.value)}><option value="">Choose one</option>{p.accounts.data!.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
}
export function Progress({ p }: { p: Posting }) {
  const r = p.live
  if (!r) return null
  const done = Math.round((r.received / r.size) * 100), site = NAME[r.site]
  return <><p role="status"><b>{r.status === 'posted' ? `Posted on ${site}.` : p.uploading ? `Sending ${r.fileName}. Keep this page open.` : r.at && later(r) ? `Scheduled for ${when(r.at)}. ${via(r)} posts it then, even if this computer is off.` : r.direct ? 'YouTube has it and is getting it ready.' : `Buffer has it and is posting it on ${site}.`}</b></p>
    {r.error && <p>{r.error}</p>}
    {p.uploading && <div className="progress" role="progressbar" aria-label="Upload progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done}%` }} /></div>}
    {r.link && <a className="button" href={r.link} target="_blank" rel="noreferrer">See it on {site} <ArrowUpRight aria-hidden /></a>}</>
}
/** For a TikTok that was refused as spam: everything needed to post it yourself. */
export function ByHand({ r }: { r: Post }) {
  if (!blockedAsSpam(r)) return null
  return <div className="by-hand"><p><b>Post this one by hand.</b> Sending it from here again may be blocked too. Open TikTok, choose <b>{r.fileName}</b> and paste the caption. Waiting a few hours first may help.</p>
    <div className="actions"><a className="button small primary" href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noreferrer">Open TikTok upload <ArrowUpRight aria-hidden /></a>{r.text && <Copy text={r.text} label="Copy caption" />}</div></div>
}
const via = (r: Post) => (r.direct ? 'YouTube' : 'Buffer')
const says = (r: Post) => r.error ?? (r.status === 'publishing' && r.at && later(r) ? `Scheduled for ${when(r.at)}` : { uploading: r.direct && nextPiece(r)[1] === r.size ? 'Stopped near the end. After 5 minutes, press Check to see if YouTube has it' : 'Stopped before it finished, so nothing was posted', posting: 'Waiting for Buffer', publishing: r.direct && r.at ? 'Should be public now. Press Check to be sure' : `On its way to ${NAME[r.site]}`, posted: 'Posted', failed: 'Not posted' }[r.status])
export function Recent({ p }: { p: Posting }) {
  if (p.past.error) return <Problem error={p.past.error} />
  if (!p.past.data?.length) return null
  return <Section title="Recent posts"><ul className="terms">{p.past.data.slice(0, 8).map((r) => <li key={r.id}><div><strong>{r.youtube?.title ?? r.fileName}</strong><span className="meta">{says(r)}, {ago(r.createdAt)}</span></div>
    <div className="actions">{r.link && <a className="button small" href={r.link} target="_blank" rel="noreferrer">Open <ArrowUpRight aria-hidden /></a>}{(waiting(r) || (r.direct && r.status === 'uploading')) && !p.send.busy && <button className="button small" disabled={p.check.busy} onClick={() => p.check.run(r.id)}>Check</button>}</div><ByHand r={r} /></li>)}</ul>{p.check.error && <Problem error={p.check.error} />}</Section>
}
