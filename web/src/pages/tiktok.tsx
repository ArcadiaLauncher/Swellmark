import { ArrowUpRight } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import type { SavedTikTok } from '../../../shared/types.ts'
import { planVideo, splitTags, useDraft } from '../draft.ts'
import { AiNote } from '../ai.tsx'
import { AccountBox, Progress, Ready, Recent, usePosting, VideoBox } from '../posting.tsx'
import { ago, api, bytes, tiktokSearch, useAction, useApi, useUrl } from '../lib.ts'
import { Copy, Empty, Link, Loading, Page, Problem, Section } from '../ui.tsx'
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

export function TikTokPost() {
  const d = useDraft()
  const p = usePosting('tiktok')
  const [caption, setCaption] = useState(() => [d.title, splitTags(d.tags).slice(0, 5).map((t) => `#${t.replace(/[^\p{L}\p{N}_]/gu, '')}`).filter((t) => t.length > 1).join(' ')].filter(Boolean).join(' '))
  const [about, setAbout] = useState(d.topic || d.title)
  const write = useAction(async () => { const r = await api<{ text: string }>('/api/ai/helper', { json: { kind: 'caption', topic: about, keyword: d.keyword, audience: d.audience } }); setCaption(r.text.slice(0, 2200)) })
  const [asking, setAsking] = useState(false)
  const missing = [...p.missing, !caption.trim() && 'write a caption'].filter(Boolean)
  return <Page title="Post to TikTok" lead="Write the caption, choose the video and post it from here." actions={<Link className="button" to="/tiktok">Find videos</Link>}>
    <div className="split">
      <Section title="Caption"><div className="form">
        <label>Caption and hashtags <small>{caption.length} of 2,200</small><textarea rows={5} maxLength={2200} value={caption} onChange={(e) => setCaption(e.target.value)} placeholder="The boss was NOT supposed to do that #roblox" /></label>
        <label>What happens in the video <small>for writing the caption</small><textarea rows={2} maxLength={4000} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="I open the last chest and the kraken wakes up" /></label>
        <div className="actions"><button className="button" disabled={write.busy || about.trim().length < 3} onClick={() => write.run()}>{write.busy ? 'Writing' : 'Write a caption'}</button><Copy text={caption} /></div>
        <AiNote busy={write.busy} />{write.error && <Problem error={write.error} />}
      </div></Section>
      <div>
        <Section title="Video"><Ready p={p}><div className="form">
          <Progress p={p} />
          {!p.send.busy && <><VideoBox p={p} /><AccountBox p={p} />
            <button className="button primary" disabled={missing.length > 0} onClick={() => setAsking(true)}>Review and post</button>{missing.length > 0 && <p className="meta">Still to do: {missing.join(', ')}.</p>}</>}
          {p.to && <p className="meta">Goes to {p.to.name}, right away. TikTok sounds cannot be added here, so put any music in the video first.</p>}
        </div></Ready>{p.send.error && <Problem error={p.send.error} />}</Section>
        <Recent p={p} />
      </div>
    </div>
    {asking && p.file && p.to && <Confirm onClose={() => setAsking(false)}><h2>Post this video on TikTok?</h2><dl className="review"><div><dt>File</dt><dd>{p.file.name}, {bytes(p.file.size)}</dd></div><div><dt>Account</dt><dd>{p.to.name}</dd></div><div><dt>Caption</dt><dd>{caption}</dd></div><div><dt>AI label</dt><dd>Not added. If the video has AI-made parts, add the label yourself on TikTok.</dd></div><div><dt>Visibility</dt><dd>Posted right away, for people to see. To remove it, delete it in TikTok.</dd></div></dl>
      <div className="actions"><button className="button primary" onClick={() => { setAsking(false); void p.send.run({ text: caption }) }}>Post on TikTok</button><button className="button" onClick={() => setAsking(false)}>Go back</button></div></Confirm>}
  </Page>
}
