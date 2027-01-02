// The parts the YouTube and TikTok posting pages share. YouTube is posted to directly, TikTok through Buffer.
import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { becomesShort, blockedAsSpam, clearTime, missed, nextPiece, nextSlot, samePost, tooClose, wentOut, type VideoFacts } from '../../shared/metrics.ts'
import type { BestTime, Post, PostAccount, PostSite, YouTubeDetails } from '../../shared/types.ts'
import { ago, api, ApiError, capital, clock, go, times, useAction, useApi, useUrl, when } from './lib.ts'
import { Confirm, Copy, FileDrop, Link, Loading, Problem, Section, useStatus } from './ui.tsx'

const NAME = { youtube: 'YouTube', tiktok: 'TikTok' }
const waiting = (r: Post) => r.status === 'posting' || r.status === 'publishing'
const later = (r: Post) => r.at !== null && Date.parse(r.at) > Date.now()
const scheduled = (r: Post) => r.status === 'publishing' && later(r)
const cut = (s: string, max = 80) => { const c = [...s.replace(/\s+/g, ' ').trim()]; return c.length > max ? `${c.slice(0, max).join('').trim()}…` : c.join('') }
const nameOf = (r: Post) => r.youtube?.title ?? (cut(r.text) || r.fileName)
/** The video's own page in YouTube Studio, or Studio itself when its id is not known. */
const studio = (r: Post) => { const id = /[?&]v=([\w-]+)/.exec(r.link ?? '')?.[1]; return `https://studio.youtube.com/${id ? `video/${id}/edit` : ''}` }

// --- The video, read before anything is sent ---
/** A video's length and shape. Some files cannot be read here, and then nothing is said about them. */
function useFacts(file: File | null) {
  const [facts, setFacts] = useState<VideoFacts | null>(null)
  useEffect(() => {
    setFacts(null)
    if (!file) return
    const v = document.createElement('video'), url = URL.createObjectURL(file)
    v.preload = 'metadata'; v.muted = true
    v.onloadedmetadata = () => { if (Number.isFinite(v.duration) && v.videoWidth) setFacts({ seconds: v.duration, width: v.videoWidth, height: v.videoHeight }) }
    v.src = url
    return () => { v.onloadedmetadata = null; v.removeAttribute('src'); v.load(); URL.revokeObjectURL(url) }
  }, [file])
  return facts
}
function about(site: PostSite, f: VideoFacts) {
  const is = `${clock(f.seconds)}, ${f.height > f.width ? 'upright' : f.height === f.width ? 'square' : 'sideways'}.`
  if (site === 'youtube') return `${is} ${becomesShort(f) ? 'YouTube makes this one a Short.' : 'It goes up as a normal video. Shorts are upright or square, and 3 minutes at most.'}`
  return [is, f.width > f.height && 'TikTok shows a sideways video small, with empty space above and below.', f.seconds <= 60 && 'TikTok’s Creator Rewards only pay for videos longer than a minute.'].filter(Boolean).join(' ')
}

// --- Sending ---
/** Seconds between looks at a post after it is sent. Buffer allows about 1,000 requests in 30 days, so there are few. */
const LOOKS = [20, 20, 20, 30, 30, 40, 60, 60, 60, 60]
/** The same video often goes to both sites, so the file can go along to the other page. */
let along: File | null = null

export function usePosting(site: PostSite) {
  const { status: { buffer } } = useStatus()
  const configured = site === 'youtube' || buffer.configured
  const past = useApi<Post[]>(`/api/posts?site=${site}`)
  const others = useApi<number[]>(site === 'tiktok' ? '/api/tiktok/times' : null)
  const reload = () => { past.reload(); others.reload() }
  const [fresh, setFresh] = useState(0)
  const accounts = useApi<PostAccount[]>(configured ? `/api/post-accounts?site=${site}${fresh ? `&fresh=1&n=${fresh}` : ''}` : null)
  const [picked, setPicked] = useState('')
  const to = accounts.data?.find((a) => a.id === picked) ?? (accounts.data?.length === 1 ? accounts.data[0] : undefined)
  const [came] = useState(() => along) // already sent to the other site
  const [file, setFile] = useState(came)
  useEffect(() => { along = null }, [])
  const facts = useFacts(file)
  const [live, setLive] = useState<Post | null>(null)
  const [sent, setSent] = useState<File | null>(null)
  // Only the newest send is watched. Leaving the page or starting another video ends the watching, not the post.
  const turn = useRef(0), wake = useRef(() => {})
  const unwatch = () => { turn.current++; wake.current() }
  useEffect(() => unwatch, [])
  const pause = (seconds: number) => new Promise<void>((ok) => { const id = setTimeout(ok, seconds * 1000); wake.current = () => { clearTimeout(id); ok() } })
  const send = useAction(async (what: { text: string; at?: string; youtube?: YouTubeDetails }) => {
    const f = file!, mine = ++turn.current, over = () => mine !== turn.current
    let rec: Post | null = null
    try {
      rec = await api<Post>('/api/posts', { json: { site, name: f.name, size: f.size, account: to!.id, ...what } })
      setLive(rec)
      for (let misses = 0; rec.status === 'uploading' && !over();) {
        const [from, end] = nextPiece(rec)
        try { rec = await api<Post>(`/api/posts/${rec.id}?start=${from}`, { method: 'PUT', body: f.slice(from, end) }); setLive(rec); misses = 0 } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'offline' || ++misses > 5) throw e
          await pause(2 ** misses)
        }
      }
      if (rec.status !== 'uploading') { setFile(null); setSent(f); reload() } // cleared, so the same video is not posted twice by accident
      // A scheduled TikTok gets one look, to be sure Buffer will really post it by itself.
      for (const s of !later(rec) ? LOOKS : rec.direct ? [] : [5]) {
        if (!waiting(rec) || over()) break
        await pause(s)
        if (over()) break
        const now: Post | null = await api<Post>(`/api/posts/${rec.id}`).catch(() => null) // a look that fails says nothing about the post
        if (now && !over()) { rec = now; setLive(rec) }
      }
      if (rec.status === 'failed') throw new ApiError('failed', rec.error ?? 'The video was not posted.')
    } catch (e) {
      setLive(null)
      if (rec?.status === 'failed' && !blockedAsSpam(rec)) setFile(f) // nothing was posted, so it can be tried again
      if (rec?.direct && rec.status === 'uploading' && nextPiece(rec)[1] === rec.size) { setFile(null); throw new ApiError('unsure', 'The connection dropped at the very end, so YouTube may already have the video. Wait 5 minutes, then press Check under Recent posts before you post it again.') }
      throw e
    } finally { reload() }
  })
  const check = useAction(async (id: string) => { await api(`/api/posts/${id}`); reload() })
  const uploading = live?.status === 'uploading'
  useEffect(() => {
    if (!uploading) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])
  const missing = [!file && 'choose a video', !to && 'choose the account', to && !to.ready && (site === 'youtube' ? 'sign in with Google again' : 'connect the account again in Buffer')].filter(Boolean) as string[]
  return { site, configured, past, others: others.data ?? (others.error ? [] : null), reload, accounts, again: () => setFresh((n) => n + 1), picked, setPicked, to, file, facts, choose: setFile, live, uploading, sent, came, another: () => { unwatch(); setLive(null); setFile(null) }, send, check, missing }
}
type Posting = ReturnType<typeof usePosting>

// --- When to post ---
/** The date box wants local time without a zone. */
const localInput = (t: number | Date) => { const d = new Date(t); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16) }
/** The chosen time, and the best one from the user's own earlier videos. `others` are times to stay an hour away from. null means they are still loading. */
export function usePostTime(site: PostSite, onPick: () => void, others: number[] | null = NONE) {
  const { status } = useStatus()
  const [text, setText] = useState('')
  const zone = encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)
  const timing = useApi<{ timing: BestTime }>(status.scores && (site === 'youtube' || status.tiktok.stats) ? `/api/${site === 'tiktok' ? 'tiktok/' : ''}timing?tz=${zone}` : null)
  const slot = timing.data?.timing.best[0]
  const best = slot && others ? clearTime(others, nextSlot(slot).getTime()) : null
  const pick = (t: number) => { setText(localInput(t)); onPick() }
  // The address can ask for the best time, or for the time the same video was given on the other site.
  const asked = useUrl().searchParams.get('at'), wanted = asked === 'best' ? best : Number(asked), done = useRef(false)
  useEffect(() => { if (wanted && wanted > Date.now() + 5 * 60_000 && !done.current) { done.current = true; pick(wanted) } }, [wanted])
  const at = text ? new Date(text).getTime() : null
  return { site, text, setText, slot, best, pick, at, ok: at !== null && at > Date.now() + 5 * 60_000 }
}
const NONE: number[] = []
/** The button works before a set time is chosen too, and then chooses it. */
export function TimeBox({ t, open, label }: { t: ReturnType<typeof usePostTime>; open: boolean; label: string }) {
  const best = t.best ? new Date(t.best) : null
  return <>{open && <label>{label}<input type="datetime-local" value={t.text} min={localInput(Date.now())} onChange={(e) => t.setText(e.target.value)} /></label>}
    {best && t.slot && <p className="best-time"><button type="button" className="button small" onClick={() => t.pick(t.best!)}>Use my best time</button><span className="meta">{capital(when(best))}. {t.site === 'tiktok' ? 'TikToks' : 'Videos'} posted around then did {times(t.slot.index!)} your usual.</span></p>}</>
}
/** Why a time is too close to another TikTok, with a button for the first clear one. Nothing when it is clear. */
export function TooClose({ at, others, onPick }: { at: number; others: number[]; onPick?: (t: number) => void }) {
  const near = tooClose(others, at)
  if (near === null) return null
  const free = clearTime(others, Math.max(at, Date.now() + 6 * 60_000))
  return <div className="notice" role="status"><div><p>Another TikTok {near > Date.now() ? 'goes out' : 'was sent'} {when(near)}. TikTok may block posts less than an hour apart as spam.</p>{onPick && <button type="button" className="button small" onClick={() => onPick(free)}>Post {when(free)} instead</button>}</div></div>
}

/** Shows what is still to set up, or the page's own form. */
export function Ready({ p, children }: { p: Posting; children: ReactNode }) {
  const site = NAME[p.site], { status: { google } } = useStatus()
  if (!p.configured) return <><p>Swellmark posts to {site} through Buffer, a service with a free plan. Videos go live on your profile, not to your {site} inbox. Set it up once, then post from here.</p><Link className="button primary" to="/settings#buffer">Set up posting</Link></>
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
export function VideoBox({ p }: { p: Posting }) {
  return <div><FileDrop label="Choose your video" note={`MP4, MOV, M4V, AVI or WebM${p.site === 'tiktok' ? ', up to 1\u00a0GB' : ''}`} accept="video/mp4,video/quicktime,video/webm,.mov,.m4v,.avi" file={p.file} onFile={p.choose} />
    {p.facts && <p className="meta facts">{about(p.site, p.facts)}</p>}<SentBefore p={p} link /></div>
}
/** A word before the same file goes to the same site a second time. */
export function SentBefore({ p, link }: { p: Posting; link?: boolean }) {
  const old = p.file && samePost(p.past.data ?? [], { site: p.site, fileName: p.file.name, size: p.file.size })
  if (!old) return null
  return <div className="notice sent-before" role="status"><div><p>{scheduled(old) ? `This video is already set to go out ${when(old.at!)}.` : `You already posted this video on ${NAME[p.site]} ${ago(wentOut(old))}.`} {p.site === 'tiktok' ? 'TikTok may block a repeat as spam.' : 'Posting it again makes a second copy.'}</p>
    {link && old.link && !scheduled(old) && <a className="button small" href={old.link} target="_blank" rel="noreferrer">See it <ArrowUpRight aria-hidden /></a>}</div></div>
}
export function AccountBox({ p }: { p: Posting }) {
  if ((p.accounts.data?.length ?? 0) < 2) return null
  return <label>{NAME[p.site]} account<select value={p.picked} onChange={(e) => p.setPicked(e.target.value)}><option value="">Choose one</option>{p.accounts.data!.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
}
function Progress({ p }: { p: Posting }) {
  const r = p.live
  if (!r) return null
  const done = Math.round((r.received / r.size) * 100), site = NAME[r.site]
  const says = r.status === 'posted' ? (r.site === 'tiktok' ? 'Posted. It is live on your TikTok profile.' : 'Posted on YouTube.')
    : r.status === 'cancelled' ? 'Cancelled.'
    : p.uploading ? `Sending ${r.fileName}. Keep this page open.`
    : r.at && later(r) ? `Scheduled for ${when(r.at)}. ${r.direct ? 'YouTube' : 'Buffer'} posts it then, even if this computer is off.`
    : r.direct ? 'YouTube has it and is getting it ready.' : `Buffer has it and is posting it on ${site}. This can take a few minutes.`
  return <><p role="status"><b>{says}</b></p>
    {r.error && <p>{r.error}</p>}
    {p.uploading && <div className="progress" role="progressbar" aria-label="Upload progress" aria-valuenow={done} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${done}%` }} /></div>}
  </>
}
/** After a video is sent: how it is going, and what to do next. `draft` names a saved draft for another video, which `onOther` would replace. */
export function Sent({ p, children, draft, onOther, onAnother }: { p: Posting; children?: ReactNode; draft?: string; onOther?: () => void; onAnother: () => void }) {
  const [asking, setAsking] = useState(false)
  const r = p.live
  if (!r) return null
  const other = p.site === 'tiktok' ? 'youtube' : 'tiktok'
  const both = (fill = onOther) => { fill?.(); along = p.sent; go(`${other === 'tiktok' ? '/tiktok/post' : '/upload'}${r.at && later(r) ? `?at=${Date.parse(r.at)}` : ''}`) }
  return <Section title={nameOf(r)}><Progress p={p} />
    {!p.uploading && <>{children}<div className="actions">{p.sent && p.sent !== p.came && <button className="button primary" onClick={() => (draft ? setAsking(true) : both())}>{other === 'tiktok' ? 'Post it on TikTok too' : 'Upload it to YouTube too'}</button>}
      {r.link && <a className="button" href={r.link} target="_blank" rel="noreferrer">See it on {NAME[r.site]} <ArrowUpRight aria-hidden /></a>}
      {r.direct && <a className="button" href={studio(r)} target="_blank" rel="noreferrer">Open YouTube Studio <ArrowUpRight aria-hidden /></a>}
      <button className="button" onClick={() => { p.another(); onAnother() }}>Post another video</button></div></>}
    {asking && <Confirm onClose={() => setAsking(false)}><h2>Which details should YouTube get?</h2><p>Your draft is for another video: “{cut(draft!)}”. Using this caption replaces it.</p>
      <div className="actions"><button className="button primary" onClick={() => both()}>Use this caption</button><button className="button" onClick={() => both(() => {})}>Use my draft</button></div></Confirm>}</Section>
}

// --- What was posted, and what is still to come ---
/** For a TikTok that was refused as spam: everything needed to post it yourself. */
export function ByHand({ r, reload }: { r: Post; reload?: () => void }) {
  const done = useAction(async () => { await api(`/api/posts/${r.id}/posted`, { method: 'POST' }); reload?.() })
  if (!blockedAsSpam(r)) return null
  return <div className="by-hand"><p><b>Post this one by hand.</b> Sending it from here again may be blocked too. Open TikTok, choose <b>{r.fileName}</b> and paste the caption. Waiting a few hours first may help.</p>
    <div className="actions"><a className="button small primary" href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noreferrer">Open TikTok upload <ArrowUpRight aria-hidden /></a>{r.text && <Copy text={r.text} label="Copy caption" />}{reload && <button className="button small" disabled={done.busy} onClick={() => done.run()}>I posted it</button>}</div>{done.error && <Problem error={done.error} />}</div>
}
/** Posts waiting for their time. TikToks can still be moved or cancelled. A YouTube video only in YouTube Studio, because the sign-in here may add videos but not change them. */
export function ComingUp({ posts, reload }: { posts: Post[]; reload: () => void }) {
  const [open, setOpen] = useState<{ r: Post; what: 'move' | 'cancel' } | null>(null)
  const [text, setText] = useState('')
  const moving = open?.what === 'move'
  const others = useApi<number[]>(moving && open.r.site === 'tiktok' ? '/api/tiktok/times' : null)
  const change = useAction(async () => {
    await api(`/api/posts/${open!.r.id}/${open!.what}`, { json: moving ? { at: new Date(text).toISOString() } : {} })
    setOpen(null); reload()
  })
  const show = (r: Post, what: 'move' | 'cancel') => { setText(localInput(Date.parse(r.at!))); setOpen({ r, what }) }
  const list = posts.filter(scheduled).sort((a, b) => a.at!.localeCompare(b.at!))
  if (!list.length) return null
  const at = text ? new Date(text).getTime() : null
  return <Section title="Coming up"><ul className="terms posts">{list.map((r) => <li key={r.id}><div><strong>{nameOf(r)}</strong><span className="meta">{capital(when(r.at!))}, on {NAME[r.site]}</span></div>
    <div className="actions">{r.direct ? <a className="button small" href={studio(r)} target="_blank" rel="noreferrer">Change it in YouTube Studio <ArrowUpRight aria-hidden /></a> : <><button className="button small" onClick={() => show(r, 'move')}>Change time</button><button className="button small" onClick={() => show(r, 'cancel')}>Cancel it</button></>}</div></li>)}</ul>
    {open && <Confirm onClose={() => setOpen(null)}>
      <h2>{moving ? 'Post it at another time' : 'Cancel this post?'}</h2><p><b>{nameOf(open.r)}</b></p>
      {moving ? <div className="form"><label>Goes live<input type="datetime-local" value={text} min={localInput(Date.now())} onChange={(e) => setText(e.target.value)} /></label>
        {at !== null && others.data && <TooClose at={at} others={others.data.filter((t) => t !== Date.parse(open.r.at!))} onPick={(t) => setText(localInput(t))} />}</div>
        : <p>It will not go out {when(open.r.at!)}. To post it later, choose the video and send it again.</p>}
      {change.error && <Problem error={change.error} />}
      <div className="actions"><button className={`button ${moving ? 'primary' : 'danger'}`} disabled={change.busy || (moving && !(at !== null && at > Date.now() + 5 * 60_000))} onClick={() => change.run()}>{change.busy ? 'Asking Buffer' : moving ? 'Save the new time' : 'Cancel the post'}</button><button className="button" onClick={() => setOpen(null)}>{moving ? 'Go back' : 'Keep it'}</button></div>
    </Confirm>}</Section>
}
const STATE = { uploading: 'Uploading', posting: 'Waiting', publishing: 'On its way', posted: 'Posted', failed: 'Not posted', cancelled: 'Cancelled' }
function note(r: Post) {
  if (r.error) return r.error
  if (r.stopped) return r.direct && nextPiece(r)[1] === r.size ? 'It stopped near the end. After 5 minutes, press Check to see if YouTube has it.' : 'It seems to have stopped. Nothing was posted.'
  if (r.status === 'publishing' && r.direct && r.at) return 'It should be public now. Press Check to be sure.'
  return null
}
function Facts({ r }: { r: Post }) {
  const more = note(r), over = r.stopped || r.status === 'posted' || r.status === 'failed'
  const time = over ? ` ${ago(wentOut(r))}` : r.status === 'cancelled' ? (r.at ? `, was set for ${when(r.at)}` : '') : r.status === 'uploading' ? '' : `, sent ${ago(wentOut(r))}`
  return <div><strong>{nameOf(r)}</strong><span className="meta"><b className={r.status}>{r.byHand ? 'Posted by hand' : r.stopped ? 'Stopped' : STATE[r.status]}</b>{time}</span>{more && <span className="meta">{more}</span>}</div>
}
/** For Overview: a scheduled post can fail while nobody is looking. */
export function Missed({ posts, reload }: { posts: Post[]; reload: () => void }) {
  const list = missed(posts)
  if (!list.length) return null
  return <Section title="Did not go out"><ul className="terms posts">{list.map((r) => <li key={r.id}><Facts r={r} />
    <div className="actions">{!blockedAsSpam(r) && <Link className="button small" to={r.site === 'tiktok' ? '/tiktok/post' : '/upload'}>{r.site === 'tiktok' ? 'Open Post to TikTok' : 'Open Upload'}</Link>}</div><ByHand r={r} reload={reload} /></li>)}</ul></Section>
}
export function Recent({ p }: { p: Posting }) {
  if (p.past.error) return <Problem error={p.past.error} />
  const all = p.past.data ?? [], past = all.filter((r) => !scheduled(r)).slice(0, 8)
  return <><ComingUp posts={all} reload={p.reload} />
    {past.length > 0 && <Section title="Recent posts"><ul className="terms posts">{past.map((r) => <li key={r.id}><Facts r={r} />
      <div className="actions">{r.link && <a className="button small" href={r.link} target="_blank" rel="noreferrer">Open <ArrowUpRight aria-hidden /></a>}{(waiting(r) || (r.direct && r.status === 'uploading')) && !p.send.busy && <button className="button small" disabled={p.check.busy} onClick={() => p.check.run(r.id)}>Check</button>}</div><ByHand r={r} reload={p.reload} /></li>)}</ul>{p.check.error && <Problem error={p.check.error} />}</Section>}</>
}
