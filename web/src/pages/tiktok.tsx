import { ArrowUpRight } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { nextPiece } from '../../../shared/metrics.ts'
import type { SavedTikTok, TikTokDraft } from '../../../shared/types.ts'
import { planVideo, splitTags, useDraft } from '../draft.ts'
import { AiNote } from '../ai.tsx'
import { ago, api, ApiError, bytes, tiktokSearch, useAction, useApi, useUrl } from '../lib.ts'
import { Copy, Empty, FileDrop, Link, Loading, Page, Problem, Section, useStatus } from '../ui.tsx'
import { Confirm } from './upload.tsx'

export function TikTokFind() {
  const words = useApi<string[]>('/api/keywords')
  const saved = useApi<SavedTikTok[]>('/api/tiktok/saved')
  const [q, setQ] = useState('')
  const pasted = useUrl().searchParams.get('link') ?? ''
  const [link, setLink] = useState(pasted)
  useEffect(() => { if (pasted) setLink(pasted) }, [pasted])
  const [note, setNote] = useState('')
  const add = useAction(async () => { await api('/api/tiktok/saved', { json: { link, note } }); setLink(''); setNote(''); saved.reload() })
  const drop = useAction(async (id: string) => { await api(`/api/tiktok/saved?id=${id}`, { method: 'DELETE' }); saved.reload() })
  const go = (e: FormEvent) => { e.preventDefault(); if (q.trim()) window.open(tiktokSearch(q.trim()), '_blank', 'noreferrer') }
  return <Page title="TikTok" lead="Search on TikTok, then keep the videos worth studying here." actions={<Link className="button" to="/tiktok/post">Post a video</Link>}>
    <div className="split wide-left">
      <Section title="Saved videos">
        {saved.error ? <Problem error={saved.error} retry={saved.reload} /> : !saved.data ? <Loading rows={2} /> : !saved.data.length ? <Empty>Nothing saved yet. Copy a link in TikTok and paste it on this page.</Empty>
          : <ul className="terms saved">{saved.data.map((v) => <li key={v.id}><div><strong>@{v.author}</strong>{v.note && <p>{v.note}</p>}<span className="meta">Saved {ago(v.savedAt)}</span></div>
            <div className="actions"><a className="button small" href={v.url} target="_blank" rel="noreferrer">Open <ArrowUpRight aria-hidden /></a><button className="button small" onClick={() => planVideo(`A video that uses what works in a TikTok by @${v.author}${v.note ? `: ${v.note}` : ''}. In mine: `)}>Use this idea</button><button className="button small" disabled={drop.busy} aria-label={`Remove video by ${v.author}`} onClick={() => drop.run(v.id)}>Remove</button></div></li>)}</ul>}
        {drop.error && <Problem error={drop.error} />}
      </Section>
      <div>
        <Section title="Search TikTok">
          <form className="row" onSubmit={go}><input aria-label="Search TikTok" value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} placeholder="roblox tycoon" enterKeyHint="search" /><button className="button primary" disabled={!q.trim()}>Search</button></form>
          <p className="meta">Results open on TikTok in your browser. TikTok does not let apps like this one search its videos.</p>
          {words.data && words.data.length > 0 && <><h3>Your saved keywords</h3><div className="chips">{words.data.slice(0, 12).map((w) => <a key={w} href={tiktokSearch(w)} target="_blank" rel="noreferrer">{w}</a>)}</div></>}
        </Section>
        <Section title="Save a video"><form className="form" onSubmit={(e) => { e.preventDefault(); void add.run() }}>
          <label>TikTok link<input value={link} maxLength={1000} required onChange={(e) => setLink(e.target.value)} placeholder="https://www.tiktok.com/@name/video/..." /></label>
          <label>Why it works <small>optional</small><textarea rows={2} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder="Shows the boss in the first second" /></label>
          <button className="button primary" disabled={add.busy || !link.trim()}>Save</button>
          {add.error && <p className="field-error" role="alert">{add.error.message}</p>}
        </form></Section>
      </div>
    </div>
  </Page>
}

const SAYS = { uploading: 'Stopped before it finished', processing: 'TikTok is checking it', in_inbox: 'In your TikTok inbox', failed: '' }
export function TikTokPost() {
  const { status: { tiktok } } = useStatus()
  const d = useDraft()
  const past = useApi<TikTokDraft[]>('/api/tiktok/drafts')
  const [caption, setCaption] = useState(() => [d.title, splitTags(d.tags).slice(0, 5).map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((t) => t.length > 1).join(' ')].filter(Boolean).join(' '))
  const [about, setAbout] = useState(d.topic || d.title)
  const write = useAction(async () => { const r = await api<{ text: string }>('/api/ai/helper', { json: { kind: 'caption', topic: about, keyword: d.keyword, audience: d.audience } }); setCaption(r.text.slice(0, 2200)) })
  const [file, setFile] = useState<File | null>(null)
  const [asking, setAsking] = useState(false)
  const [live, setLive] = useState<TikTokDraft | null>(null)
  const stop = useRef(false)
  useEffect(() => { stop.current = false; return () => { stop.current = true } }, [])
  const send = useAction(async (f: File) => {
    setAsking(false)
    try {
      let rec = await api<TikTokDraft>('/api/tiktok/drafts', { json: { name: f.name, size: f.size } })
      setLive(rec)
      for (let misses = 0; rec.status === 'uploading' && !stop.current;) {
        const [from, to] = nextPiece(rec)
        try { rec = await api<TikTokDraft>(`/api/tiktok/drafts/${rec.id}?start=${from}`, { method: 'PUT', body: f.slice(from, to) }); setLive(rec); misses = 0 } catch (e) {
          if (!(e instanceof ApiError) || e.code !== 'offline' || ++misses > 5) throw e
          await new Promise((r) => setTimeout(r, 1000 * 2 ** misses))
        }
      }
      for (let i = 0; rec.status === 'processing' && i < 60 && !stop.current; i++) {
        await new Promise((r) => setTimeout(r, 5000))
        rec = await api<TikTokDraft>(`/api/tiktok/drafts/${rec.id}`); setLive(rec)
      }
      if (rec.status === 'failed') { setLive(null); throw new ApiError('failed', rec.error ?? 'TikTok did not accept the video.') }
    } catch (e) { setLive(null); throw e } finally { past.reload() }
  })
  const uploading = live?.status === 'uploading'
  useEffect(() => {
    if (!uploading) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [uploading])

  return <Page title="Post to TikTok" lead="Write the caption here, then post with TikTok’s own page or from your phone." actions={<Link className="button" to="/tiktok">Find videos</Link>}>
    <div className="split">
      <Section title="Caption"><div className="form">
        <label>Caption and hashtags <small>{caption.length} of 2,200</small><textarea rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="The boss was NOT supposed to do that #roblox" /></label>
        <label>What happens in the video <small>for writing the caption</small><textarea rows={2} maxLength={4000} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="I open the last chest and the kraken wakes up" /></label>
        <div className="actions"><button className="button" disabled={write.busy || about.trim().length < 3} onClick={() => write.run()}>{write.busy ? 'Writing' : 'Write a caption'}</button><Copy text={caption} /></div>
        <AiNote busy={write.busy} />{write.error && <Problem error={write.error} />}
      </div></Section>
      <div>
        <Section title="Post on TikTok’s page"><p>Copy the caption, then choose your video there. You can post publicly or schedule it.</p><a className="button primary" href="https://www.tiktok.com/tiktokstudio/upload" target="_blank" rel="noreferrer">Open TikTok upload <ArrowUpRight aria-hidden /></a></Section>
        <Section title="Send to your phone as a draft">
          {!tiktok.drafts ? <><p>Swellmark can send the video to your TikTok inbox. You finish and post it in the TikTok app. This needs a free TikTok developer app.</p><Link className="button" to="/settings#tiktok">Set up TikTok</Link></> : <div className="form">
            {live && <><p role="status"><b>{live.status === 'in_inbox' ? 'It is in your TikTok inbox. Open the TikTok app, tap the message, paste the caption and post.' : live.status === 'processing' ? 'Sent. TikTok is checking it.' : `Sending ${live.fileName}`}</b></p>
              {uploading && <div className="progress" role="progressbar" aria-label="Upload progress" aria-valuenow={Math.round((live.received / live.size) * 100)} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${(live.received / live.size) * 100}%` }} /></div>}</>}
            {!send.busy && <><FileDrop label="Choose your video" accept="video/mp4,video/quicktime,video/webm,.mov" file={file} onFile={(f) => { setFile(f); setLive(null) }} />
              <button className="button primary" disabled={!file} onClick={() => setAsking(true)}>Send draft</button></>}
            <p className="meta">Goes to {tiktok.name ?? 'your TikTok account'}. TikTok allows 5 unposted drafts a day.</p>
          </div>}
          {send.error && <Problem error={send.error} />}
        </Section>
        {past.data && past.data.length > 0 && <Section title="Recent drafts"><ul className="terms">{past.data.slice(0, 8).map((r) => <li key={r.id}><div><strong>{r.fileName}</strong><span className="meta">{r.error ?? SAYS[r.status]}, {ago(r.createdAt)}</span></div></li>)}</ul></Section>}
      </div>
    </div>
    {asking && file && <Confirm onClose={() => setAsking(false)}><h2>Send this video to TikTok?</h2><dl className="review"><div><dt>File</dt><dd>{file.name}, {bytes(file.size)}</dd></div><div><dt>Account</dt><dd>{tiktok.name ?? 'Your signed-in account'}</dd></div><div><dt>Visibility</dt><dd>Draft in your inbox. Nobody sees it until you post it.</dd></div></dl>
      <div className="actions"><button className="button primary" onClick={() => send.run(file)}>Send draft</button><button className="button" onClick={() => setAsking(false)}>Go back</button></div></Confirm>}
  </Page>
}
