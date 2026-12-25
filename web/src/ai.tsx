import { useEffect, type ReactNode } from 'react'
import type { QwenState } from '../../shared/types.ts'
import { go, useApi } from './lib.ts'
import { Link, useStatus } from './ui.tsx'

/** Says who answers on this page, what it costs and what it is doing. */
export function AiNote({ busy = false, eyes = false }: { busy?: boolean; eyes?: boolean }) {
  const { status: { ai, claude, demo } } = useStatus()
  const { data, reload } = useApi<QwenState>(ai === 'qwen' ? '/api/qwen' : null)
  useEffect(() => { reload(); if (!busy) return; const t = setInterval(reload, 3000); return () => clearInterval(t) }, [busy, reload])
  if (ai === 'claude') {
    if (claude.connected) return <p className="meta">Uses Claude. About ${claude.spentUsd.toFixed(2)} of your ${claude.limitUsd} monthly limit used so far (estimate).</p>
    return <p className="meta">{demo ? 'Claude is not connected, so answers here are templates. ' : 'Claude is not connected. '}<Link to="/settings#claude">Connect it</Link></p>
  }
  if (!data) return <p className="meta">Uses Qwen on this computer.</p>
  if (data.state === 'missing') return <p className="meta">Qwen is not set up{demo ? ', so answers here are templates' : ''}. <Link to="/settings#ai">Set it up</Link></p>
  if (data.state === 'no_model' || (eyes && data.state === 'ready' && !data.eyes)) return <p className="meta">{eyes ? 'Reviewing pictures needs one more Qwen model.' : 'Ollama has no Qwen model yet.'} <Link to="/settings#ai">Set it up</Link></p>
  const loaded = eyes ? data.eyesLoaded : data.loaded
  if (busy) return <p className="meta" role="status">{loaded ? (eyes ? 'Qwen is looking at it.' : 'Qwen is writing.') : 'Loading Qwen. From a hard disk this can take a few minutes. After that it answers faster.'}</p>
  return <p className="meta">Uses Qwen on this computer. Free and private.{!loaded && ' The first answer takes longer while the model loads.'}</p>
}

/** A question handed over from another page. The coach asks it as soon as it opens. */
let queued = ''
export const askCoach = (q: string) => { queued = q; go('/coach') }
export const takeQuestion = () => { const q = queued; queued = ''; return q }

const inline = (s: string): ReactNode[] => s.split(/(\*\*[^*\n]+\*\*)/).map((p, i) => (/^\*\*.+\*\*$/.test(p) ? <b key={i}>{p.slice(2, -2)}</b> : p.replace(/(^|\s)\*(\S[^*\n]*\S|\S)\*(?=[\s.,!?:;)]|$)/g, '$1$2')))
/** Shows the simple formatting models use: headings, bold and lists. Everything else stays plain text. */
export function Rich({ text }: { text: string }) {
  const out: ReactNode[] = []
  let list: ReactNode[] = []
  const flush = () => { if (list.length) out.push(<ul key={out.length} className="rich-list">{list}</ul>); list = [] }
  text.split('\n').forEach((line, i) => {
    const item = /^(\s*)([-*•]|\d{1,2}[.)])\s+(.+)$/.exec(line)
    if (item) { list.push(<li key={i} className={item[1].length > 1 ? 'sub' : ''}><span aria-hidden>{/\d/.test(item[2]) ? item[2] : '•'}</span><div>{inline(item[3])}</div></li>); return }
    if (!line.trim()) return
    flush()
    const head = /^#{1,4}\s+(.+)$/.exec(line), next = /^\**Next:?\**:?\s*(.+)$/i.exec(line)
    out.push(head ? <h3 key={i}>{inline(head[1])}</h3> : next ? <p key={i} className="next-step"><b>Next</b><span>{inline(next[1].replace(/\*\*$/, ''))}</span></p> : <p key={i}>{inline(line)}</p>)
  })
  flush()
  return <div className="rich">{out}</div>
}
