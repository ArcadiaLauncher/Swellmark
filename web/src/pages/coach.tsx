import { ArrowUp, Square } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Audit, Channel, ScoredVideo } from '../../../shared/types.ts'
import { AiNote, Rich, takeQuestion } from '../ai.tsx'
import { planVideo } from '../draft.ts'
import { ApiError, times, useApi } from '../lib.ts'
import { fixQuestion } from './mine.tsx'
import { Copy, Link, Page, Problem, Section, useStatus } from '../ui.tsx'

interface Msg { role: 'user' | 'assistant'; text: string }
const STARTERS: [string, string][] = [
  ['What should my next video be?', 'Picks from what worked for you and for channels you track'],
  ['Why did my best video beat the rest?', 'Compares its title, length and timing with the others'],
  ['What should I stop doing?', 'Looks at the uploads that fell short'],
  ['Plan my next four uploads', 'Four titles, in order, with a reason for each'],
]
const TIKTOK_STARTER: [string, string] = ['What should my next TikTok be?', 'Picks from what worked in your own TikToks']
const FOLLOW_UPS = ['Give me three titles for that', 'Make it more specific', 'What could go wrong?']

// Kept on this computer, so a chat is still there after closing the app.
let chat: Msg[] = []
try { const old = JSON.parse(localStorage.getItem('coach') ?? '[]'); if (Array.isArray(old)) chat = old.filter((m) => typeof m?.text === 'string' && m.text) } catch { /* start empty */ }
function keep(m: Msg[]) { chat = m.slice(-60); try { localStorage.setItem('coach', JSON.stringify(chat)) } catch { /* memory only */ } }

export function Coach() {
  const { status, reload } = useStatus()
  const [msgs, setMsgs] = useState<Msg[]>(chat)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const stop = useRef<AbortController | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const audit = useApi<{ channel: Channel; audit: Audit }>(status.scores ? '/api/audit' : null)
  const standouts = useApi<ScoredVideo[]>(status.scores ? '/api/standouts?days=30' : null)

  const tiktok = useApi<{ audit: Audit }>(status.scores && status.tiktok.stats ? '/api/tiktok/audit' : null)

  useEffect(() => { if (!busy) keep(msgs) }, [msgs, busy])
  useEffect(() => () => stop.current?.abort(), [])
  useEffect(() => { box.current?.scrollTo({ top: box.current.scrollHeight }) }, [msgs])

  const send = async (q: string, before = msgs) => {
    if (!q.trim() || stop.current) return
    const mine = stop.current = new AbortController()
    const asked: Msg[] = [...before, { role: 'user', text: q.trim() }]
    setMsgs(asked); setText(''); setBusy(true); setError(null)
    let got = ''
    try {
      const res = await fetch('/api/ai/coach', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: asked.slice(-39).filter((m, i) => i || m.role === 'user') }), signal: mine.signal })
      if (!res.ok) { const e = await res.json().catch(() => null); throw new ApiError(e?.error?.code ?? 'server', e?.error?.message ?? 'The coach could not answer.') }
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader()
      for (;;) { const { value, done } = await reader.read(); if (done) break; got += value; setMsgs([...asked, { role: 'assistant', text: got }]) }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setError(e instanceof ApiError ? e : new ApiError('offline', 'The connection to Swellmark dropped. Try again.'))
    } finally {
      stop.current = null
      if (!got) { setMsgs(before); setText(q) }
      setBusy(false); reload()
    }
  }
  const latest = useRef(send)
  latest.current = send
  useEffect(() => { const t = setTimeout(() => { const q = takeQuestion(); if (q) void latest.current(q) }); return () => clearTimeout(t) }, [])

  const todo = audit.data?.audit.findings.filter((f) => !f.ok).slice(0, 3) ?? []
  const tiktokTodo = tiktok.data?.audit.findings.filter((f) => !f.ok).slice(0, 2) ?? []
  const top = standouts.data?.[0]
  const last = msgs.at(-1)
  return <Page title="Coach" lead={`Ask about your channel. The coach sees your recent uploads${status.scores ? ', your audit' : ''}${status.tiktok.stats ? ', your TikToks' : ''} and the channels you track.`} actions={msgs.length > 0 && <button className="button" disabled={busy} onClick={() => { setMsgs([]); setError(null) }}>New chat</button>}>
    <div className="coach">
      <section className="panel chat" aria-label="Chat">
        <div className="messages" ref={box} aria-live="polite" aria-busy={busy}>
          {msgs.length === 0 && <div className="opening"><h2>What do you want to work on?</h2><div className="starters">{(status.tiktok.stats ? [...STARTERS.slice(0, 3), TIKTOK_STARTER] : STARTERS).map(([s, why]) => <button key={s} onClick={() => send(s)}><b>{s}</b><span>{why}</span></button>)}</div></div>}
          {msgs.map((m, i) => <div key={i} className={`msg ${m.role}`}><span className="sr">{m.role === 'user' ? 'You: ' : 'Coach: '}</span>{m.role === 'user' ? m.text : <Rich text={m.text} />}
            {m.role === 'assistant' && !(busy && i === msgs.length - 1) && <div className="actions"><Copy text={m.text} /><button className="button small" onClick={() => planVideo(m.text.replace(/\*\*|^#+\s*/gm, '').slice(0, 1500))}>Plan it in Workshop</button>{i === msgs.length - 1 && msgs[i - 1] && <button className="button small" onClick={() => send(msgs[i - 1].text, msgs.slice(0, -2))}>Answer again</button>}</div>}</div>)}
          {busy && last?.role === 'user' && <div className="thinking" role="status"><i /><i /><i /><span className="sr">The coach is reading your numbers</span></div>}
        </div>
        {error && <Problem error={error} />}
        {!busy && last?.role === 'assistant' && <div className="chips">{FOLLOW_UPS.map((f) => <button key={f} onClick={() => send(f)}>{f}</button>)}</div>}
        <form className="composer" onSubmit={(e) => { e.preventDefault(); void send(text) }}>
          <textarea aria-label="Your question" rows={1} value={text} maxLength={4000} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(text) } }} placeholder="Ask about your channel" />
          {busy ? <button type="button" className="send" aria-label="Stop" onClick={() => stop.current?.abort()}><Square aria-hidden /></button> : <button className="send" aria-label="Ask" disabled={!text.trim()}><ArrowUp aria-hidden /></button>}
        </form>
        <AiNote busy={busy} />
      </section>
      <aside>
        <Section title="Worth asking about">
          {todo.length > 0 && <ul className="asks">{todo.map((f) => <li key={f.id}><div><strong>{f.title}</strong><span className="meta">{f.evidence}</span></div><button className="button small" disabled={busy} onClick={() => send(fixQuestion(f))}>Ask</button></li>)}</ul>}
          {tiktokTodo.length > 0 && <ul className="asks">{tiktokTodo.map((f) => <li key={f.id}><div><strong>TikTok: {f.title}</strong><span className="meta">{f.evidence}</span></div><button className="button small" disabled={busy} onClick={() => send(fixQuestion(f, 'tiktok'))}>Ask</button></li>)}</ul>}
          {top && <ul className="asks"><li><div><strong>{top.title}</strong><span className="meta">{times(top.scores!.multiple!)} usual for {top.channelTitle}</span></div><button className="button small" disabled={busy} onClick={() => send(`"${top.title}" by ${top.channelTitle} got ${times(top.scores!.multiple!)} their usual views. Why did it work, and what would my own version look like?`)}>Ask</button></li></ul>}
          {!todo.length && !tiktokTodo.length && !top && <p className="meta">{audit.error?.code === 'no_my_channel' ? <>Tell Swellmark <Link to="/">which channel is yours</Link> and the coach can use its numbers.</> : status.scores ? 'Track a few channels, and their best videos show up here.' : 'Scores are off for real data, so the coach works from views, titles and dates.'}</p>}
        </Section>
        <p className="meta aside-note">The coach can be wrong. Check a number before you act on it.</p>
      </aside>
    </div>
  </Page>
}
