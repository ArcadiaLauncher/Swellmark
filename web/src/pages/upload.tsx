import { useEffect, useRef, useState } from 'react'
import { checklist, nextSlot, tagChars } from '../../../shared/metrics.ts'
import type { BestTime, UploadDetails, UploadRecord } from '../../../shared/types.ts'
import { clearDraft, setDraft, splitTags, useDraft } from '../draft.ts'
import { ago, api, ApiError, bytes, times, useAction, useApi, useUrl } from '../lib.ts'
import { ChecklistView, Empty, FileDrop, Link, Page, Problem, Ring, Section, useStatus } from '../ui.tsx'

const CATEGORIES: [string, string][] = [['20', 'Gaming'], ['27', 'Education'], ['28', 'Science and technology'], ['24', 'Entertainment'], ['22', 'People and blogs'], ['26', 'How-to and style'], ['23', 'Comedy'], ['1', 'Film and animation'], ['10', 'Music'], ['17', 'Sports'], ['19', 'Travel'], ['15', 'Pets and animals'], ['2', 'Cars'], ['25', 'News and politics']]
type When = 'private' | 'unlisted' | 'public' | 'schedule'
type YesNo = '' | 'yes' | 'no'
const LABEL = { private: 'private', unlisted: 'unlisted', public: 'public' }

/** Sends the file piece by piece. After a dropped connection it asks how much arrived and continues from there. */
async function sendFile(rec: UploadRecord, file: File, chunk: number, stop: AbortSignal, onProgress: (r: UploadRecord) => void) {
  let misses = 0
  while (rec.status === 'uploading') {
    const at = rec.received
    try {
      rec = await api<UploadRecord>(`/api/uploads/${rec.id}?start=${at}`, { method: 'PUT', body: file.slice(at, at + chunk), signal: stop })
      onProgress(rec)
      misses = rec.received > at || rec.status !== 'uploading' ? 0 : misses + 1
    } catch (e) {
      if (stop.aborted) throw e
      if (!(e instanceof ApiError) || !['offline', 'app_closed', 'google', 'server'].includes(e.code)) throw e
      misses++
    }
    if (misses > 5) throw new ApiError('offline', 'The connection keeps dropping. Your progress is saved: press Continue to pick up where it stopped.')
    if (misses) await new Promise((r) => setTimeout(r, 1000 * 2 ** misses))
  }
  if (rec.status === 'failed') throw new ApiError('failed', rec.error ?? 'YouTube did not accept the video.')
  return rec
}

export function UploadPage() {
  const { status, reload: refresh } = useStatus()
  const d = useDraft()
  const past = useApi<{ chunk: number; uploads: UploadRecord[] }>('/api/uploads')
  const [file, setFile] = useState<File | null>(null)
  const [category, setCategory] = useState(() => localStorage.getItem('category') ?? '20')
  const [when, setWhen] = useState<When>('private')
  const [at, setAt] = useState('')
  const [kids, setKids] = useState<YesNo>('')
  const [ai, setAi] = useState<YesNo>('')
  const [paid, setPaid] = useState(false)
  const [notify, setNotify] = useState(true)
  const [asking, setAsking] = useState(false)
  const [live, setLive] = useState<UploadRecord | null>(null)
  const [thumbNote, setThumbNote] = useState('')
  const stop = useRef<AbortController | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const timing = useApi<{ timing: BestTime }>(status.scores ? `/api/timing?tz=${encodeURIComponent(Intl.DateTimeFormat().resolvedOptions().timeZone)}` : null)
  const slot = timing.data?.timing.best[0]
  const wantBest = useUrl().searchParams.get('at') === 'best'
  // The date box wants local time without a zone.
  const useBest = () => { if (!slot) return; const t = nextSlot(slot); setWhen('schedule'); setAt(new Date(t.getTime() - t.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)) }
  useEffect(() => { if (wantBest) useBest() }, [wantBest, slot])
  const busy = live?.status === 'uploading'

  useEffect(() => {
    if (!busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [busy])
  useEffect(() => () => stop.current?.abort(), [])

  const tags = splitTags(d.tags)
  const ready = checklist({ title: d.title, description: d.description, tags, keyword: d.keyword })
  const local = at ? new Date(at) : null
  const missing = [
    !file && 'choose a video file', !d.title.trim() && 'add a title', /[<>]/.test(d.title + d.description) && 'remove < and > from the title and description',
    tagChars(tags) > 500 && 'shorten the tags to 500 characters', new Blob([d.description]).size > 5000 && 'shorten the description to 5,000 characters',
    !kids && 'say if it is made for kids', !ai && 'say if it has realistic AI content', when === 'schedule' && !(local && local.getTime() > Date.now() + 5 * 60_000) && 'pick a time at least 5 minutes from now',
  ].filter(Boolean) as string[]

  const run = async (rec: UploadRecord, f: File) => {
    stop.current = new AbortController()
    setLive(rec)
    try {
      const done = await sendFile(rec, f, past.data?.chunk ?? 8 * 1024 * 1024, stop.current.signal, setLive)
      if (d.thumb) await api(`/api/videos/${done.videoId}/thumbnail`, { method: 'POST', body: d.thumb, headers: { 'Content-Type': d.thumb.type } }).then(() => setThumbNote('Thumbnail added.'), (e: ApiError) => setThumbNote(`The video is up, but the thumbnail was not added: ${e.message}`))
    } finally { past.reload(); refresh() }
  }
  const start = useAction(async () => {
    setAsking(false); setThumbNote('')
    const details: UploadDetails = { title: d.title.trim(), description: d.description, tags, categoryId: category, privacy: when === 'schedule' ? 'private' : when, ...(when === 'schedule' ? { publishAt: local!.toISOString() } : {}), madeForKids: kids === 'yes', syntheticMedia: ai === 'yes', paidPromotion: paid, notify }
    await run(await api<UploadRecord>('/api/uploads', { json: { details, name: file!.name, size: file!.size } }), file!)
  })
  const resume = useAction(async (rec: UploadRecord, f: File) => {
    if (f.name !== rec.fileName || f.size !== rec.size) throw new ApiError('wrong_file', `Choose the same file as before: ${rec.fileName}, ${bytes(rec.size)}.`)
    await run(await api<UploadRecord>(`/api/uploads/${rec.id}`), f)
  })
  const working = start.busy || resume.busy
  const where = when === 'schedule' ? `scheduled for ${local?.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : LABEL[when]

  if (!status.google.connected) return <Page title="Upload" lead="Send videos to your channel from here."><Section title="Connect YouTube first"><p>Uploading needs your permission. You sign in on Google’s own page, and Swellmark never sees your password.</p>{status.google.configured ? <a className="button primary" href="/auth/google">Sign in with Google</a> : <Link className="button primary" to="/settings">Set up Google sign-in</Link>}</Section></Page>
  return <Page title="Upload" lead={status.demo ? 'Practice run: this uses sample data, so nothing is sent to YouTube.' : `Uploads go to ${status.google.channelTitle ?? 'your channel'}.`}>
    {live && <Section title={live.status === 'done' ? (live.demo ? 'Practice upload finished' : 'Your video is on YouTube') : live.status === 'failed' ? 'Upload stopped' : `Uploading ${live.fileName}`}>
      <div className="progress" role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round((live.received / live.size) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${(live.received / live.size) * 100}%` }} /></div>
      <p className="meta">{bytes(live.received)} of {bytes(live.size)}{busy && '. Keep this page open.'}</p>
      {live.status === 'done' && <><p>{live.demo ? 'Nothing was sent to YouTube.' : 'YouTube is still processing it, so HD can take a while.'} {thumbNote}</p><div className="actions">{!live.demo && <a className="button primary" href={`https://studio.youtube.com/video/${live.videoId}/edit`} target="_blank" rel="noreferrer">Open in YouTube Studio</a>}<button className="button" onClick={() => { setLive(null); setFile(null); clearDraft(); setKids(''); setAi(''); setThumbNote(''); if (input.current) input.current.value = '' }}>Upload another</button></div></>}
      {busy && working && <button className="button" onClick={() => { stop.current?.abort(); setLive(null) }}>Pause</button>}
    </Section>}
    {(start.error ?? resume.error) && (start.error ?? resume.error)!.name !== 'AbortError' && <Problem error={(start.error ?? resume.error)!} />}
    {!working && live?.status !== 'done' && <div className="split wide-left">
      <Section title="Details"><div className="form">
        <FileDrop inputRef={input} label="Choose your video" accept="video/*,.mkv" file={file} onFile={(f) => { setFile(f); if (!d.title) setDraft({ title: f.name.replace(/\.[^.]+$/, '').slice(0, 100) }) }} />
        <label>Title <small>{[...d.title].length} of 100</small><input value={d.title} maxLength={100} onChange={(e) => setDraft({ title: e.target.value })} /></label>
        <label>Description<textarea rows={7} value={d.description} onChange={(e) => setDraft({ description: e.target.value })} /></label>
        <label>Tags <small>{tagChars(tags)} of 500</small><textarea rows={2} value={d.tags} onChange={(e) => setDraft({ tags: e.target.value })} /></label>
        <div className="two"><label>Thumbnail <small>{d.thumb ? d.thumb.name : 'optional'}</small><input type="file" accept="image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f) setDraft({ thumb: f }) }} /></label><label>Category<select value={category} onChange={(e) => { setCategory(e.target.value); try { localStorage.setItem('category', e.target.value) } catch { /* not kept */ } }}>{CATEGORIES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
        <fieldset><legend>Who can see it</legend><div className="radios">{([['private', 'Private', 'Only you'], ['unlisted', 'Unlisted', 'Anyone with the link'], ['schedule', 'Scheduled', 'Private, then public at a set time'], ['public', 'Public', 'Everyone, right away']] as const).map(([k, t, s]) => <label key={k}><input type="radio" name="when" checked={when === k} onChange={() => setWhen(k)} /><span>{t}<small>{s}</small></span></label>)}</div>
          {when === 'schedule' && <label>Goes public<input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></label>}
          {slot && <p className="best-time"><button type="button" className="button small" onClick={useBest}>Use my best time</button> <span className="meta">{nextSlot(slot).toLocaleString('en-US', { weekday: 'long', hour: 'numeric' })}. Videos posted around then did {times(slot.index!)} your usual.</span></p>}</fieldset>
        <fieldset><legend>Is it made for kids? <small>YouTube legally needs your answer</small></legend><div className="radios inline"><label><input type="radio" name="kids" checked={kids === 'yes'} onChange={() => setKids('yes')} />Yes</label><label><input type="radio" name="kids" checked={kids === 'no'} onChange={() => setKids('no')} />No</label></div></fieldset>
        <fieldset><legend>Does it show realistic content made or changed with AI?</legend><div className="radios inline"><label><input type="radio" name="ai" checked={ai === 'yes'} onChange={() => setAi('yes')} />Yes</label><label><input type="radio" name="ai" checked={ai === 'no'} onChange={() => setAi('no')} />No</label></div></fieldset>
        <label className="check"><input type="checkbox" checked={paid} onChange={(e) => setPaid(e.target.checked)} />It includes paid promotion</label>
        <label className="check"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} />Tell subscribers when it goes public</label>
        <button className="button primary big" disabled={missing.length > 0} onClick={() => setAsking(true)}>Review and upload</button>{missing.length > 0 && <p className="meta">Still to do: {missing.join(', ')}.</p>}
      </div></Section>
      <div>
        <Section title="Before you upload" aside={<Ring value={ready.score} label="Checklist score" size={54} />}><ChecklistView list={ready} /><Link className="button small" to="/workshop">Improve it in Workshop</Link></Section>
        <Section title="Recent uploads">{past.error ? <Problem error={past.error} /> : past.data?.uploads.length ? <ul className="terms">{past.data.uploads.slice(0, 8).map((u) => <li key={u.id}><div><strong>{u.details.title}</strong><span className="meta">{u.status === 'done' ? (u.demo ? 'Practice upload' : 'Uploaded') : u.status === 'failed' ? u.error : `Stopped at ${Math.round((u.received / u.size) * 100)}%`}, {ago(u.createdAt)}</span></div>
          {u.status === 'uploading' && <label className="button small">Continue<input className="sr" type="file" accept="video/*,.mkv" onChange={(e) => { const f = e.target.files?.[0]; if (f) void resume.run(u, f); e.target.value = '' }} /></label>}</li>)}</ul> : <Empty>Nothing yet.</Empty>}</Section>
      </div>
    </div>}
    {asking && <Confirm onClose={() => setAsking(false)}><h2>Upload this video?</h2><dl className="review"><div><dt>Title</dt><dd>{d.title}</dd></div><div><dt>File</dt><dd>{file!.name}, {bytes(file!.size)}</dd></div><div><dt>Channel</dt><dd>{status.google.channelTitle ?? (status.demo ? 'None, practice run' : 'Your signed-in channel')}</dd></div><div><dt>Visibility</dt><dd>{where}</dd></div><div><dt>Made for kids</dt><dd>{kids}</dd></div><div><dt>AI content</dt><dd>{ai}</dd></div></dl>
      <div className="actions"><button className="button primary" onClick={() => start.run()}>{when === 'public' ? 'Upload and make public' : 'Upload'}</button><button className="button" onClick={() => setAsking(false)}>Go back</button></div></Confirm>}
  </Page>
}
export function Confirm({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { if (!ref.current?.open) ref.current?.showModal() }, [])
  return <dialog ref={ref} className="confirm" onCancel={(e) => { e.preventDefault(); onClose() }}><div>{children}</div></dialog>
}
