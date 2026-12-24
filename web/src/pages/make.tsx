import { useEffect, useRef, useState, type FormEvent } from 'react'
import { checklist } from '../../../shared/metrics.ts'
import type { QwenState } from '../../../shared/types.ts'
import { setDraft, splitTags, useDraft } from '../draft.ts'
import { api, ApiError, bytes, go, useAction, useApi } from '../lib.ts'
import { ChecklistView, Copy, Empty, Link, Page, Problem, Section, Tabs, useStatus } from '../ui.tsx'

type Kind = 'ideas' | 'titles' | 'description' | 'tags' | 'script'
interface Result { items: { text: string; why: string }[]; text: string; tags: string[]; sample: boolean }
const KINDS: [Kind, string][] = [['ideas', 'Ideas'], ['titles', 'Titles'], ['description', 'Description'], ['tags', 'Tags'], ['script', 'Script']]

export function ClaudeNote() {
  const { status: { claude, demo } } = useStatus()
  if (claude.connected) return <p className="meta">Uses Claude. About ${claude.spentUsd.toFixed(2)} of your ${claude.limitUsd} monthly limit used so far (estimate).</p>
  return <p className="meta">{demo ? 'Claude is not connected, so answers here are templates. ' : 'Claude is not connected. '}<Link to="/settings#claude">Connect it</Link></p>
}

function WorkshopNote({ busy }: { busy: boolean }) {
  const { status } = useStatus()
  const { data, reload } = useApi<QwenState>(status.workshopAi === 'qwen' ? '/api/qwen' : null)
  useEffect(() => { reload(); if (!busy) return; const t = setInterval(reload, 3000); return () => clearInterval(t) }, [busy, reload])
  if (status.workshopAi === 'claude') return <ClaudeNote />
  if (!data) return <p className="meta">Uses Qwen on this computer.</p>
  if (data.state === 'missing' || data.state === 'no_model') return <p className="meta">{data.state === 'missing' ? 'Qwen is not set up' : 'Ollama has no Qwen model yet'}{status.demo && data.state === 'missing' ? ', so answers here are templates. ' : '. '}<Link to="/settings#workshop">Set it up</Link></p>
  if (busy) return <p className="meta" role="status">{data.loaded ? 'Qwen is writing.' : 'Loading Qwen. From a hard disk this can take a few minutes. After that it answers faster.'}</p>
  return <p className="meta">Uses Qwen on this computer. Free, and nothing is sent to the internet.{!data.loaded && ' The first answer takes longer while the model loads.'}</p>
}

export function Workshop({ topic }: { topic: string }) {
  const d = useDraft()
  const [kind, setKind] = useState<Kind>('titles')
  const [minutes, setMinutes] = useState(8)
  const [out, setOut] = useState<Partial<Record<Kind, Result>>>({})
  useEffect(() => { if (topic) setDraft({ topic, keyword: topic }) }, [topic])
  const { status, reload } = useStatus()
  const ask = useAction(async () => {
    const r = await api<Result>('/api/ai/helper', { json: { kind, topic: d.topic || (kind === 'ideas' ? 'Anything that fits my channel' : ''), keyword: d.keyword, audience: d.audience, minutes } })
    setOut((o) => ({ ...o, [kind]: r })); reload()
  })
  const r = out[kind]
  const check = checklist({ title: d.title, description: d.description, tags: splitTags(d.tags), keyword: d.keyword })
  return <Page title="Workshop" lead="Plan one video from idea to upload. What you pick here follows you to the Upload page." actions={<Link className="button primary" to="/upload">Take it to Upload</Link>}>
    <div className="split">
      <div>
        <Section title="The video">
          <form className="form" onSubmit={(e) => { e.preventDefault(); void ask.run() }}>
            <label>What happens in it<textarea rows={4} value={d.topic} onChange={(e) => setDraft({ topic: e.target.value })} placeholder="I rebuild my tycoon map with only 50 parts, and the last room breaks everything" required={kind !== 'ideas'} minLength={3} maxLength={4000} /></label>
            <div className="two"><label>Main keyword <small>optional</small><input value={d.keyword} maxLength={100} onChange={(e) => setDraft({ keyword: e.target.value })} /></label><label>Who it is for <small>optional</small><input value={d.audience} maxLength={300} onChange={(e) => setDraft({ audience: e.target.value })} /></label></div>
            <Tabs label="What to write" value={kind} options={KINDS} onChange={setKind} />
            {kind === 'script' && <label>Length in minutes<input type="number" min={1} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>}
            <button className="button primary" disabled={ask.busy}>{ask.busy ? 'Writing' : `Write ${KINDS.find(([k]) => k === kind)![1].toLowerCase()}`}</button><WorkshopNote busy={ask.busy} />
          </form>
        </Section>
        {ask.error && <Problem error={ask.error} />}
        {r && <Section title={KINDS.find(([k]) => k === kind)![1]} aside={r.sample ? <span className="tag">Template, not a real answer</span> : undefined}>
          {status.workshopAi === 'qwen' && !r.sample && <p className="meta">Check it before you use it. Qwen can make up details{kind === 'script' && ', and long scripts come out shorter than you asked'}.</p>}
          {r.items.length > 0 && <ul className="picks">{r.items.map((i) => <li key={i.text}><div><strong>{i.text}</strong><p className="meta">{i.why}</p></div><button className="button small" onClick={() => setDraft(kind === 'ideas' ? { topic: i.text, title: i.text } : { title: i.text })}>Use</button></li>)}</ul>}
          {r.text && <><p className="prose tall">{r.text}</p><div className="actions"><Copy text={r.text} /><button className="button small" onClick={() => setDraft(kind === 'script' ? { script: r.text } : { description: r.text })}>{kind === 'script' ? 'Keep' : 'Use'}</button></div></>}
          {r.tags.length > 0 && <><div className="chips">{r.tags.map((t) => <span key={t}>{t}</span>)}</div><div className="actions"><Copy text={r.tags.join(', ')} /><button className="button small" onClick={() => setDraft({ tags: r.tags.join(', ') })}>Use</button></div></>}
        </Section>}
      </div>
      <Section title="Your draft" aside={<b className="tally">{check.score} / 100</b>}>
        <div className="form">
          <label>Title <small>{[...d.title].length} of 100</small><input value={d.title} maxLength={100} onChange={(e) => setDraft({ title: e.target.value })} /></label>
          <label>Description<textarea rows={7} value={d.description} onChange={(e) => setDraft({ description: e.target.value })} /></label>
          <label>Tags <small>separated by commas</small><textarea rows={2} value={d.tags} onChange={(e) => setDraft({ tags: e.target.value })} /></label>
          {d.script && <label>Script<textarea rows={8} value={d.script} onChange={(e) => setDraft({ script: e.target.value })} /></label>}
        </div>
        <h3>Checklist</h3><ChecklistView list={check} />
      </Section>
    </div>
  </Page>
}

// --- Thumbnail ---
interface Facts { w: number; h: number; size: number; contrast: number }
async function inspect(file: File): Promise<Facts> {
  const img = await createImageBitmap(file)
  const c = document.createElement('canvas'); c.width = 64; c.height = 36
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.drawImage(img, 0, 0, 64, 36)
  const px = g.getImageData(0, 0, 64, 36).data, lum: number[] = []
  for (let i = 0; i < px.length; i += 4) lum.push((0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255)
  const avg = lum.reduce((a, b) => a + b, 0) / lum.length
  return { w: img.width, h: img.height, size: file.size, contrast: Math.sqrt(lum.reduce((a, b) => a + (b - avg) ** 2, 0) / lum.length) }
}
async function forClaude(file: File) {
  const img = await createImageBitmap(file)
  const k = Math.min(1, 1280 / img.width)
  const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k)
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.88).split(',')[1]
}

export function Thumbnail() {
  const d = useDraft()
  const [tab, setTab] = useState<'make' | 'check'>('make')
  return <Page title="Thumbnail" lead="Make a simple thumbnail, or check one you already have at the sizes people really see." actions={<Tabs label="Mode" value={tab} options={[['make', 'Make'], ['check', 'Check']]} onChange={setTab} />}>
    {tab === 'make' ? <Maker onDone={(f) => { setDraft({ thumb: f }); setTab('check') }} /> : <Checker file={d.thumb} title={d.title} />}
  </Page>
}

const W = 1280, H = 720
function Maker({ onDone }: { onDone: (f: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [photo, setPhoto] = useState<ImageBitmap | null>(null)
  const [o, set] = useState({ text: 'It finally works', back: '#0e4f59', ink: '#ffffff', edge: '#12262b', size: 150, at: 'left' as 'left' | 'center' | 'right', y: 50, shade: 25 })
  const [bad, setBad] = useState('')
  useEffect(() => {
    let stale = false
    void document.fonts.load('900 100px "Schibsted Grotesk Variable"').catch(() => {}).then(() => {
      const g = canvas.current?.getContext('2d')
      if (!g || stale) return
      g.fillStyle = o.back; g.fillRect(0, 0, W, H)
      if (photo) {
        const k = Math.max(W / photo.width, H / photo.height)
        g.drawImage(photo, (W - photo.width * k) / 2, (H - photo.height * k) / 2, photo.width * k, photo.height * k)
        g.fillStyle = `rgb(0 0 0 / ${o.shade / 100})`; g.fillRect(0, 0, W, H)
      }
      const font = (s: number) => { g.font = `900 ${s}px "Schibsted Grotesk Variable", Arial, sans-serif` }
      font(o.size); g.textAlign = o.at; g.textBaseline = 'middle'; g.lineJoin = 'round'
      const lines: string[] = []
      for (const part of o.text.split('\n')) {
        let line = ''
        for (const w of part.split(' ')) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > W - 140 && line) { lines.push(line); line = w } else line = t }
        lines.push(line)
      }
      const widest = Math.max(1, ...lines.map((l) => g.measureText(l).width))
      const size = Math.min(o.size, o.size * ((W - 140) / widest), (H - 60) / (lines.length * 1.05))
      font(size)
      const x = o.at === 'left' ? 70 : o.at === 'right' ? W - 70 : W / 2, block = lines.length * size * 1.05
      const top = 30 + (H - 60 - block) * (o.y / 100)
      lines.forEach((l, i) => { const y = top + (i + 0.5) * size * 1.05; g.strokeStyle = o.edge; g.lineWidth = size * 0.16; g.strokeText(l, x, y); g.fillStyle = o.ink; g.fillText(l, x, y) })
    })
    return () => { stale = true }
  }, [o, photo])
  const file = () => new Promise<File>((r) => canvas.current!.toBlob((b) => r(new File([b!], 'thumbnail.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92))
  const count = o.text.trim().split(/\s+/).length
  return <div className="split wide-left">
    <Section><canvas ref={canvas} width={W} height={H} className="canvas" role="img" aria-label={`Thumbnail preview with the words ${o.text}`} /><p className="meta">1280 x 720. YouTube covers the bottom-right corner with the video length.</p></Section>
    <Section title="Design"><div className="form">
      <label>Picture <small>optional, stays on this computer</small><input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; setBad(''); if (f) try { setPhoto(await createImageBitmap(f)) } catch { setBad('That picture could not be opened.') } }} /></label>{bad && <p className="field-error" role="alert">{bad}</p>}
      <label>Words<textarea rows={2} value={o.text} maxLength={80} onChange={(e) => set({ ...o, text: e.target.value })} /></label>{count > 5 && <p className="field-error">{count} words. Four or fewer are easier to read on a phone.</p>}
      <div className="three"><label>Background<input type="color" value={o.back} onChange={(e) => set({ ...o, back: e.target.value })} /></label><label>Words<input type="color" value={o.ink} onChange={(e) => set({ ...o, ink: e.target.value })} /></label><label>Outline<input type="color" value={o.edge} onChange={(e) => set({ ...o, edge: e.target.value })} /></label></div>
      <Tabs label="Align" value={o.at} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(at) => set({ ...o, at })} />
      <label>Size<input type="range" min={70} max={260} value={o.size} onChange={(e) => set({ ...o, size: Number(e.target.value) })} /></label>
      <label>Height on the picture<input type="range" min={0} max={100} value={o.y} onChange={(e) => set({ ...o, y: Number(e.target.value) })} /></label>
      {photo && <label>Darken picture<input type="range" min={0} max={80} value={o.shade} onChange={(e) => set({ ...o, shade: Number(e.target.value) })} /></label>}
      <div className="actions"><button className="button primary" onClick={async () => onDone(await file())}>Use and check it</button><button className="button" onClick={async () => { const a = document.createElement('a'); a.href = URL.createObjectURL(await file()); a.download = 'thumbnail.jpg'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000) }}>Save as JPG</button></div>
    </div></Section>
  </div>
}

function Checker({ file, title }: { file: File | null; title: string }) {
  const [url, setUrl] = useState('')
  const [facts, setFacts] = useState<Facts | null>(null)
  const [bad, setBad] = useState('')
  const [review, setReview] = useState<{ text: string; sample: boolean } | null>(null)
  const { reload } = useStatus()
  useEffect(() => {
    setFacts(null); setReview(null); setBad('')
    if (!file) return
    const u = URL.createObjectURL(file)
    setUrl(u)
    let stale = false
    inspect(file).then((f) => { if (!stale) setFacts(f) }, () => { if (!stale) setBad('That picture could not be opened. Use a JPG or PNG.') })
    return () => { stale = true; URL.revokeObjectURL(u) }
  }, [file])
  const ask = useAction(async () => { setReview(await api('/api/ai/thumbnail', { json: { image: await forClaude(file!), type: 'image/jpeg', title: title.slice(0, 200) } })); reload() })
  const items = facts ? [
    { id: 'size', label: 'Big enough', ok: facts.w >= 1280 && facts.h >= 720, detail: `${facts.w} x ${facts.h}`, fix: 'Export at 1280 x 720 or larger.', weight: 1 },
    { id: 'ratio', label: 'Fits the frame', ok: Math.abs(facts.w / facts.h - 16 / 9) < 0.02, detail: `Shape ${(facts.w / facts.h).toFixed(2)} to 1`, fix: 'Crop to 16:9, or YouTube adds bars or cuts it.', weight: 1 },
    { id: 'type', label: 'File type', ok: ['image/jpeg', 'image/png'].includes(file!.type), detail: `${file!.type.replace('image/', '').toUpperCase()}, ${bytes(facts.size)}`, fix: 'Save it as JPG or PNG.', weight: 1 },
    { id: 'contrast', label: 'Light and dark areas stand apart', ok: facts.contrast >= 0.16, detail: `Contrast ${Math.round(facts.contrast * 100)}, aim for 16 or more`, fix: 'Darken the background or brighten the subject.', weight: 1 },
  ] : []
  return <div className="split wide-left">
    <Section title="How people will see it">
      <label className="filebox">Choose a thumbnail<input type="file" accept="image/jpeg,image/png" onChange={(e) => { const f = e.target.files?.[0]; if (f) setDraft({ thumb: f }) }} /></label>
      {bad ? <p className="field-error" role="alert">{bad}</p> : file && url ? <div className="previews">{([[360, 'Home page'], [168, 'Suggested'], [120, 'Phone search']] as const).map(([w, name]) => <figure key={w}><span className="thumb" style={{ width: w }}><img src={url} alt={`Thumbnail at ${name} size`} /><small>12:34</small></span><figcaption>{name}</figcaption></figure>)}</div> : <Empty>Choose a JPG or PNG, or make one on the Make tab.</Empty>}
    </Section>
    <Section title="Checks">{facts ? <><ChecklistView list={{ score: 0, items }} /><div className="actions"><button className="button primary" disabled={ask.busy} onClick={() => ask.run()}>{ask.busy ? 'Looking' : 'Ask Claude to review it'}</button><button className="button" onClick={() => go('/upload')}>Take it to Upload</button></div><ClaudeNote />{ask.error && <Problem error={ask.error} />}{review && <p className="prose">{review.text}</p>}</> : <Empty>Size, shape and contrast show here once you choose a picture.</Empty>}</Section>
  </div>
}

// --- Coach ---
interface Msg { role: 'user' | 'assistant'; text: string }
const STARTERS = ['What should my next video be?', 'Why did my best video beat the rest?', 'What should I stop doing?', 'Plan my next four uploads']
let chat: Msg[] = [] // survives moving between pages
export function Coach() {
  const [msgs, setMsgs] = useState<Msg[]>(chat)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const stop = useRef<AbortController | null>(null)
  const end = useRef<HTMLDivElement>(null)
  const { reload } = useStatus()
  useEffect(() => { chat = msgs }, [msgs])
  useEffect(() => () => stop.current?.abort(), [])
  useEffect(() => { if (msgs.length) end.current?.scrollIntoView({ block: 'nearest' }) }, [msgs])
  const send = async (q: string) => {
    if (!q.trim() || busy) return
    const before = msgs
    const asked: Msg[] = [...msgs, { role: 'user', text: q.trim() }]
    setMsgs(asked); setText(''); setBusy(true); setError(null)
    stop.current = new AbortController()
    let got = ''
    try {
      const res = await fetch('/api/ai/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: asked.slice(-39).filter((m, i) => i || m.role === 'user') }), signal: stop.current.signal })
      if (!res.ok) { const e = await res.json().catch(() => null); throw new ApiError(e?.error?.code ?? 'server', e?.error?.message ?? 'The coach could not answer.') }
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) { const { value, done } = await reader.read(); if (done) break; got += value; setMsgs([...asked, { role: 'assistant', text: got }]) }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') { setError(e instanceof ApiError ? e : new ApiError('offline', 'The connection to Swellmark dropped. Try again.')) }
      if (!got) { setMsgs(before); setText(q) }
    } finally { setBusy(false); reload() }
  }
  return <Page title="Coach" lead="Ask about your channel. The coach sees your recent uploads, audit and tracked channels." actions={msgs.length > 0 && <button className="button" disabled={busy} onClick={() => { setMsgs([]); setError(null) }}>New chat</button>}>
    <Section className="chat">
      {msgs.length === 0 && <div className="starters">{STARTERS.map((s) => <button key={s} className="button" onClick={() => send(s)}>{s}</button>)}</div>}
      <div className="messages" aria-live="polite" aria-busy={busy}>{msgs.map((m, i) => <div key={i} className={`msg ${m.role}`}><span className="sr">{m.role === 'user' ? 'You: ' : 'Coach: '}</span>{m.text}</div>)}{busy && msgs.at(-1)?.role === 'user' && <p className="meta">Reading your channel numbers</p>}<div ref={end} /></div>
      {error && <Problem error={error} />}
      <form className="row" onSubmit={(e: FormEvent) => { e.preventDefault(); void send(text) }}><input aria-label="Your question" value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} placeholder="Ask about your channel" />{busy ? <button type="button" className="button" onClick={() => stop.current?.abort()}>Stop</button> : <button className="button primary">Ask</button>}</form>
      <ClaudeNote />
    </Section>
  </Page>
}
