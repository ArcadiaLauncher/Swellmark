import { useEffect, useRef, useState } from 'react'
import { checklist } from '../../../shared/metrics.ts'
import { AiNote, Rich } from '../ai.tsx'
import { clearDraft, getDraft, setDraft, splitTags, useDraft } from '../draft.ts'
import { api, bytes, go, useAction } from '../lib.ts'
import { ChecklistView, Confirm, Copy, Empty, FileDrop, Link, Page, Problem, Ring, Section, Tabs, useStatus } from '../ui.tsx'

type Kind = 'ideas' | 'titles' | 'description' | 'tags' | 'script'
interface Result { items: { text: string; why: string }[]; text: string; tags: string[]; sample: boolean }
const KINDS: [Kind, string][] = [['ideas', 'Ideas'], ['titles', 'Titles'], ['description', 'Description'], ['tags', 'Tags'], ['script', 'Script']]
const NAME = Object.fromEntries(KINDS) as Record<Kind, string>
const CHANGES: Record<Kind, string[]> = { ideas: ['Smaller in scope', 'Better for Shorts'], titles: ['Shorter', 'More curious', 'Calmer'], description: ['Shorter', 'More personal'], tags: ['More specific'], script: ['Shorter', 'Funnier', 'Stronger opening'] }
const asText = (r: Result) => r.text || r.tags.join(', ') || r.items.map((i) => i.text).join('\n')

let made: Partial<Record<Kind, Result>> = {} // survives moving between pages
export function Workshop({ topic }: { topic: string }) {
  const d = useDraft()
  const { status, reload } = useStatus()
  const [kind, setKind] = useState<Kind>('titles')
  const [minutes, setMinutes] = useState(8)
  const [seconds, setSeconds] = useState(70)
  const [out, setOut] = useState(made)
  const [change, setChange] = useState('')
  const [clearing, setClearing] = useState(false)
  const [filled, setFilled] = useState(false)
  const [step, setStep] = useState('')
  const stop = useRef<AbortController | null>(null)
  useEffect(() => { if (topic) setDraft({ topic, keyword: topic.slice(0, 100) }) }, [topic])
  useEffect(() => { made = out }, [out])
  useEffect(() => () => stop.current?.abort(), [])

  const write = async (k: Kind, more: { change?: string; previous?: string } = {}) => {
    const now = getDraft()
    setStep(`Writing ${NAME[k].toLowerCase()}`)
    const r = await api<Result>('/api/ai/helper', { json: { kind: k, topic: now.topic || (k === 'ideas' ? 'Anything that fits my channel' : ''), keyword: now.keyword, audience: now.audience, title: k === 'titles' || k === 'ideas' ? '' : now.title, short: now.short, minutes: now.short ? seconds / 60 : minutes, ...more }, signal: stop.current!.signal })
    setOut((o) => ({ ...o, [k]: r }))
    return r
  }
  const work = async (job: () => Promise<void>) => { stop.current = new AbortController(); try { await job() } finally { setStep(''); reload() } }
  const ask = useAction((more?: { change: string; previous: string }) => work(async () => { await write(kind, more); setChange('') }))
  // Fills only what is still empty, so nothing the user typed is replaced.
  const fill = useAction(() => work(async () => {
    if (!getDraft().title.trim()) { const r = await write('titles'); const best = r.items.find((i) => i.text.length >= 25 && i.text.length <= 70 && i.text !== getDraft().topic.trim()) ?? r.items[0]; if (best && !getDraft().title.trim()) setDraft({ title: best.text }) }
    if (!getDraft().description.trim()) { const r = await write('description'); if (!getDraft().description.trim()) setDraft({ description: r.text }) }
    if (!getDraft().tags.trim()) { const r = await write('tags'); if (!getDraft().tags.trim()) setDraft({ tags: r.tags.join(', ') }) }
    setFilled(true)
  }))
  const busy = ask.busy || fill.busy, error = [ask.error, fill.error].find((e) => e && e.name !== 'AbortError')
  const r = out[kind]
  const check = checklist({ title: d.title, description: d.description, tags: splitTags(d.tags), keyword: d.keyword, isShort: d.short })
  const started = Boolean(d.title.trim() || d.description.trim() || d.tags.trim())
  const full = Boolean(d.title.trim() && d.description.trim() && d.tags.trim())
  const redo = (c: string) => { if (r && c.trim()) void ask.run({ change: c.trim(), previous: asText(r).slice(0, 12_000) }) }
  return <Page title="Workshop" lead="Plan one video from idea to upload. Your draft is kept, and follows you to Thumbnail and Upload." actions={<><Link className="button" to="/thumbnail">Make a thumbnail</Link><Link className="button primary" to="/upload">Take it to Upload</Link></>}>
    <div className="split">
      <div>
        <Section title="The video">
          <form className="form" onSubmit={(e) => { e.preventDefault(); void ask.run() }}>
            <label>What happens in it<textarea rows={4} value={d.topic} onChange={(e) => setDraft({ topic: e.target.value })} placeholder="I rebuild my tycoon map with only 50 parts, and the last room breaks everything" required={kind !== 'ideas'} minLength={3} maxLength={4000} /></label>
            <div className="two"><label>Main keyword <small>optional</small><input value={d.keyword} maxLength={100} onChange={(e) => setDraft({ keyword: e.target.value })} /></label><label>Who it is for <small>optional</small><input value={d.audience} maxLength={300} onChange={(e) => setDraft({ audience: e.target.value })} /></label></div>
            <fieldset><legend>Kind of video</legend><Tabs label="Kind of video" value={d.short ? 'short' : 'long'} options={[['long', 'Normal video'], ['short', 'Short, up to 3 minutes']]} onChange={(v) => setDraft({ short: v === 'short' })} /></fieldset>
            <fieldset><legend>What to write</legend><Tabs label="What to write" value={kind} options={KINDS} onChange={setKind} /></fieldset>
            {kind === 'script' && (d.short ? <label>Length in seconds<input type="number" min={15} max={180} value={seconds} onChange={(e) => setSeconds(Number(e.target.value))} /></label> : <label>Length in minutes<input type="number" min={1} max={60} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>)}
            <div className="actions">{busy ? <><button type="button" className="button" onClick={() => stop.current?.abort()}>Stop</button><span role="status" className="working">{step}</span></> : <><button className="button primary">{r ? 'Write new' : 'Write'} {NAME[kind].toLowerCase()}</button>{!full && <button type="button" className="button" disabled={d.topic.trim().length < 3} onClick={() => fill.run()}>Fill in my whole draft</button>}</>}</div>
            <AiNote busy={busy} />
          </form>
        </Section>
        {error && <Problem error={error} />}
        {r && <Section title={NAME[kind]} aside={r.sample ? <span className="tag">Template, not a real answer</span> : undefined}>
          {status.ai === 'qwen' && !r.sample && <p className="meta">Check it before you use it. Qwen can make up details{kind === 'script' && ', and long scripts come out shorter than you asked'}{kind === 'description' && !d.short && ', and chapter times are guesses'}.</p>}
          {r.items.length > 0 && <ul className="picks">{r.items.map((i) => { const chosen = kind === 'titles' && d.title === i.text; return <li key={i.text} className={chosen ? 'chosen' : ''}><div><strong>{i.text}</strong><p className="meta">{kind === 'titles' && `${[...i.text].length} characters. `}{i.why}</p></div><button className="button small" disabled={chosen} onClick={() => setDraft(kind === 'ideas' ? { topic: i.text, title: i.text } : { title: i.text })}>{chosen ? 'In use' : 'Use'}</button></li> })}</ul>}
          {r.text && <><div className="prose tall">{kind === 'script' ? r.text : <Rich text={r.text} />}</div><div className="actions"><Copy text={r.text} /><button className="button small" onClick={() => setDraft(kind === 'script' ? { script: r.text } : { description: r.text })}>{kind === 'script' ? 'Keep' : 'Use'}</button></div></>}
          {r.tags.length > 0 && <><div className="chips">{r.tags.map((t) => <span key={t}>{t}</span>)}</div><div className="actions"><Copy text={r.tags.join(', ')} /><button className="button small" onClick={() => setDraft({ tags: r.tags.join(', ') })}>Use</button></div></>}
          {!r.sample && <form className="change" onSubmit={(e) => { e.preventDefault(); redo(change) }}><div className="chips">{CHANGES[kind].map((c) => <button type="button" key={c} disabled={busy} onClick={() => redo(c)}>{c}</button>)}</div><div className="row"><input aria-label="Ask for a change" placeholder="Ask for a change, such as: mention the boss" maxLength={300} value={change} onChange={(e) => setChange(e.target.value)} /><button className="button" disabled={busy || !change.trim()}>Change it</button></div></form>}
        </Section>}
      </div>
      <Section title="Your draft" aside={started || d.script ? <button className="button small" onClick={() => setClearing(true)}>Start over</button> : undefined}>
        <div className="form">
          <label>Title <small>{[...d.title].length} of 100</small><input value={d.title} maxLength={100} onChange={(e) => setDraft({ title: e.target.value })} /></label>
          <label>Description<textarea rows={7} value={d.description} onChange={(e) => setDraft({ description: e.target.value })} /></label>
          <label>Tags <small>separated by commas</small><textarea rows={2} value={d.tags} onChange={(e) => setDraft({ tags: e.target.value })} /></label>
          {d.script && <><label>Script<textarea rows={8} value={d.script} onChange={(e) => setDraft({ script: e.target.value })} /></label><Link className="button small" to="/voiceover">Make a voiceover</Link></>}
        </div>
        {filled && started && <p className="notice">Read it before you upload.{!d.short && ' Chapter times are guesses until the video is edited.'}</p>}
        {started ? <><div className="score-line"><Ring value={check.score} label="Checklist score" size={64} /><h3>{check.items.filter((i) => i.ok).length} of {check.items.length} checks passed</h3></div><ChecklistView list={check} /></> : <p className="meta">A checklist starts here once your draft has a title, description or tags.</p>}
      </Section>
    </div>
    {clearing && <Confirm onClose={() => setClearing(false)}><h2>Clear this draft?</h2><p>The idea, title, description, tags, script and thumbnail are removed.</p><div className="actions"><button className="button danger" onClick={() => { clearDraft(); setOut({}); setFilled(false); setClearing(false) }}>Clear it</button><button className="button" onClick={() => setClearing(false)}>Keep it</button></div></Confirm>}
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
async function forReview(file: File) {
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
const LOOKS: [string, string, string, string][] = [['Tide', '#0e4f59', '#ffffff', '#12262b'], ['Signal', '#f4d35e', '#12262b', '#ffffff'], ['Flare', '#d9481c', '#ffffff', '#3b1206'], ['Night', '#12122b', '#8ff0d0', '#000000'], ['Paper', '#f1f5f4', '#c02616', '#ffffff'], ['Grass', '#1f7a3d', '#fff27a', '#0b2e17']]
const START = { text: 'It finally works', back: '#0e4f59', ink: '#ffffff', edge: '#12262b', size: 150, at: 'left' as 'left' | 'center' | 'right', y: 50, shade: 25, zoom: 100, px: 50, py: 50 }
let design = { o: START, photo: null as ImageBitmap | null } // survives moving between pages
function Maker({ onDone }: { onDone: (f: File) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [photo, setPhoto] = useState(design.photo)
  const [o, set] = useState(design.o)
  const title = useDraft().title.trim()
  useEffect(() => { design = { o, photo } }, [o, photo])
  const [bad, setBad] = useState('')
  useEffect(() => {
    let stale = false
    void document.fonts.load('900 100px "Schibsted Grotesk Variable"').catch(() => {}).then(() => {
      const g = canvas.current?.getContext('2d')
      if (!g || stale) return
      g.fillStyle = o.back; g.fillRect(0, 0, W, H)
      if (photo) {
        const k = Math.max(W / photo.width, H / photo.height) * (o.zoom / 100)
        g.drawImage(photo, (W - photo.width * k) * (o.px / 100), (H - photo.height * k) * (o.py / 100), photo.width * k, photo.height * k)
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
    <Section><div className="stage"><canvas ref={canvas} width={W} height={H} className="canvas" role="img" aria-label={`Thumbnail preview with the words ${o.text}`} /><small aria-hidden>12:34</small></div><p className="meta">1280 x 720. The time in the corner is only a preview: YouTube puts the video length there, so keep words away from it.</p></Section>
    <Section title="Design"><div className="form">
      <fieldset><legend>Colours</legend><div className="looks">{LOOKS.map(([name, back, ink, edge]) => <button type="button" key={name} aria-pressed={o.back === back && o.ink === ink} style={{ background: back, color: ink }} onClick={() => set({ ...o, back, ink, edge })}>{name}</button>)}</div></fieldset>
      <label>Picture <small>optional, stays on this computer</small><input type="file" accept="image/*" onChange={async (e) => { const f = e.target.files?.[0]; setBad(''); if (f) try { setPhoto(await createImageBitmap(f)) } catch { setBad('That picture could not be opened.') } }} /></label>{bad && <p className="field-error" role="alert">{bad}</p>}
      <label>Words<textarea rows={2} value={o.text} maxLength={80} onChange={(e) => set({ ...o, text: e.target.value })} /></label>{title && title !== o.text && <button type="button" className="button small" onClick={() => set({ ...o, text: title.slice(0, 80) })}>Use my title</button>}{count > 5 && <p className="field-error">{count} words. Four or fewer are easier to read on a phone.</p>}
      <div className="three"><label>Background<input type="color" value={o.back} onChange={(e) => set({ ...o, back: e.target.value })} /></label><label>Words<input type="color" value={o.ink} onChange={(e) => set({ ...o, ink: e.target.value })} /></label><label>Outline<input type="color" value={o.edge} onChange={(e) => set({ ...o, edge: e.target.value })} /></label></div>
      <Tabs label="Align" value={o.at} options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} onChange={(at) => set({ ...o, at })} />
      <label>Size<input type="range" min={70} max={260} value={o.size} onChange={(e) => set({ ...o, size: Number(e.target.value) })} /></label>
      <label>Height on the picture<input type="range" min={0} max={100} value={o.y} onChange={(e) => set({ ...o, y: Number(e.target.value) })} /></label>
      {photo && <div className="two"><label>Zoom picture<input type="range" min={100} max={300} value={o.zoom} onChange={(e) => set({ ...o, zoom: Number(e.target.value) })} /></label><label>Move left or right<input type="range" min={0} max={100} value={o.px} onChange={(e) => set({ ...o, px: Number(e.target.value) })} /></label><label>Move up or down<input type="range" min={0} max={100} value={o.py} onChange={(e) => set({ ...o, py: Number(e.target.value) })} /></label><button type="button" className="button small" onClick={() => setPhoto(null)}>Remove picture</button></div>}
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
  const ask = useAction(async () => { setReview(await api('/api/ai/thumbnail', { json: { image: await forReview(file!), type: 'image/jpeg', title: title.slice(0, 200) } })); reload() })
  const items = facts ? [
    { id: 'size', label: 'Big enough', ok: facts.w >= 1280 && facts.h >= 720, detail: `${facts.w} x ${facts.h}`, fix: 'Export at 1280 x 720 or larger.', weight: 1 },
    { id: 'ratio', label: 'Fits the frame', ok: Math.abs(facts.w / facts.h - 16 / 9) < 0.02, detail: `Shape ${(facts.w / facts.h).toFixed(2)} to 1`, fix: 'Crop to 16:9, or YouTube adds bars or cuts it.', weight: 1 },
    { id: 'type', label: 'File type', ok: ['image/jpeg', 'image/png'].includes(file!.type), detail: `${file!.type.replace('image/', '').toUpperCase()}, ${bytes(facts.size)}`, fix: 'Save it as JPG or PNG.', weight: 1 },
    { id: 'contrast', label: 'Light and dark areas stand apart', ok: facts.contrast >= 0.16, detail: `Contrast ${Math.round(facts.contrast * 100)}, aim for 16 or more`, fix: 'Darken the background or brighten the subject.', weight: 1 },
  ] : []
  return <div className="split wide-left">
    <Section title="How people will see it">
      <FileDrop label="Choose a thumbnail" note="Drop a JPG or PNG here, or click to choose" accept="image/jpeg,image/png" file={file} onFile={(f) => setDraft({ thumb: f })} />
      {bad ? <p className="field-error" role="alert">{bad}</p> : file && url ? <div className="previews">{([[360, 'Home page'], [168, 'Suggested'], [120, 'Phone search']] as const).map(([w, name]) => <figure key={w}><span className="thumb" style={{ width: w }}><img src={url} alt={`Thumbnail at ${name} size`} /><small>12:34</small></span><figcaption>{name}</figcaption></figure>)}</div> : <Empty>Choose a JPG or PNG, or make one on the Make tab.</Empty>}
    </Section>
    <Section title="Checks">{facts ? <><ChecklistView list={{ score: 0, items }} /><div className="actions"><button className="button primary" disabled={ask.busy} onClick={() => ask.run()}>{ask.busy ? 'Looking' : 'Get a review'}</button><button className="button" onClick={() => go('/upload')}>Take it to Upload</button></div><AiNote busy={ask.busy} eyes />{ask.error && <Problem error={ask.error} />}{review && <Rich text={review.text} />}</> : <Empty>Size, shape and contrast show here once you choose a picture.</Empty>}</Section>
  </div>
}
