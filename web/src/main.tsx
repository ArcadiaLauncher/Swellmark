import '@fontsource-variable/schibsted-grotesk'
import './styles.css'
import { AudioWaveform, BadgeCheck, Clock, Compass, Flame, Gauge, Image, MessageCircle, Menu, Mic, Music2, PenLine, RefreshCw, Search, Send, Settings as Cog, Upload, Users, X, type LucideIcon } from 'lucide-react'
import { Component, StrictMode, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import type { Status } from '../../shared/types.ts'
import { go, refresh, REFRESH_EVERY, since, useApi, useFreshness, useUrl } from './lib.ts'
import { Link, Loading, Page, Problem, StatusContext } from './ui.tsx'
import { UpdateBar } from './update.tsx'
import { Audit, Overview, Timing } from './pages/mine.tsx'
import { Channel, Channels, Keywords, Standouts, Trending, VideoPage } from './pages/research.tsx'
import { Coach } from './pages/coach.tsx'
import { Thumbnail, Workshop } from './pages/make.tsx'
import { UploadPage } from './pages/upload.tsx'
import { TikTokFind, TikTokPost } from './pages/tiktok.tsx'
import { VoicePage } from './pages/voice.tsx'
import { About, Settings } from './pages/settings.tsx'

const NAV: { group: string; items: [string, string, LucideIcon][] }[] = [
  { group: 'My channel', items: [['/', 'Overview', Gauge], ['/audit', 'Audit', BadgeCheck], ['/timing', 'Best time', Clock]] },
  { group: 'Find', items: [['/keywords', 'Keywords', Search], ['/standouts', 'Standouts', AudioWaveform], ['/trending', 'Trending', Flame], ['/channels', 'Channels', Users], ['/tiktok', 'TikTok', Music2]] },
  { group: 'Make', items: [['/workshop', 'Workshop', PenLine], ['/voiceover', 'Voiceover', Mic], ['/thumbnail', 'Thumbnail', Image], ['/upload', 'Upload', Upload], ['/tiktok/post', 'Post to TikTok', Send], ['/coach', 'Coach', MessageCircle]] },
]
const TABS: [string, string, LucideIcon][] = [['/', 'Overview', Gauge], ['/keywords', 'Keywords', Search], ['/upload', 'Upload', Upload], ['/coach', 'Coach', MessageCircle]]

function NavLinks({ path, onGo }: { path: string; onGo?: () => void }) {
  return <>{NAV.map((g) => <div key={g.group} className="nav-group"><h2>{g.group}</h2>{g.items.map(([to, label, Icon]) => <Link key={to} to={to} onClick={onGo} aria-current={path === to ? 'page' : undefined}><Icon aria-hidden />{label}</Link>)}</div>)}
    <div className="nav-group last"><Link to="/settings" onClick={onGo} aria-current={path === '/settings' ? 'page' : undefined}><Cog aria-hidden />Settings</Link><Link to="/about" onClick={onGo} aria-current={path === '/about' ? 'page' : undefined}><Compass aria-hidden />About</Link></div></>
}

/** One box for everything: a YouTube link opens its scorecard, a TikTok link is ready to save, a channel opens its page, words become a keyword search. */
function Finder() {
  const [text, setText] = useState('')
  const box = useRef<HTMLInputElement>(null)
  useEffect(() => { const f = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); box.current?.focus(); box.current?.select() } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [])
  const submit = (e: FormEvent) => {
    e.preventDefault()
    const t = text.trim()
    if (!t) return
    if (/^(https?:\/\/)?([\w-]+\.)?tiktok\.com\//i.test(t)) go(`/tiktok?link=${encodeURIComponent(t)}`)
    else if (/(youtube\.com\/(watch|shorts|live|embed)|youtu\.be\/)/i.test(t)) go(`/video/${encodeURIComponent(t)}`)
    else if (/^@\S+$|youtube\.com\/(@|channel\/)|^UC[\w-]{22}$/i.test(t)) go(`/channel/${encodeURIComponent(t)}`)
    else go(`/keywords?q=${encodeURIComponent(t)}`)
    setText('')
  }
  return <form className="finder" role="search" onSubmit={submit}><Search aria-hidden /><input ref={box} value={text} onChange={(e) => setText(e.target.value)} aria-label="Search a keyword, video link or @channel" placeholder="Keyword, video link or @channel" enterKeyHint="search" /><kbd aria-hidden>Ctrl K</kbd><button className="button primary small">Go</button></form>
}

/** Says how old the numbers on this page are, and gets new ones: by itself while Swellmark is on screen, or when pressed. */
function Refresh() {
  const { at, busy } = useFreshness()
  const [, tick] = useState(0)
  useEffect(() => {
    let last = Date.now()
    const look = () => { if (document.hidden) return; tick((n) => n + 1); if (Date.now() - last >= REFRESH_EVERY) { last = Date.now(); void refresh(false) } }
    const timer = setInterval(look, 20_000)
    document.addEventListener('visibilitychange', look)
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look) }
  }, [])
  if (at === null) return null
  return <button className="refresh" aria-label={`Refresh. Updated ${since(at)}`} disabled={busy} onClick={() => refresh(true)} title="Get new numbers. They also refresh every 5 minutes while Swellmark is open on screen."><RefreshCw aria-hidden className={busy ? 'turning' : ''} /><span><b>Refresh</b><small>{busy ? 'Getting new numbers' : `Updated ${since(at)}`}</small></span></button>
}
function RefreshProblem() {
  const { problem } = useFreshness()
  return problem ? <p className="refresh-problem" role="alert">These are still the earlier numbers. {problem}</p> : null
}

class Guard extends Component<{ children: ReactNode; at: string }, { broken: boolean; at: string }> {
  state = { broken: false, at: this.props.at }
  static getDerivedStateFromError() { return { broken: true } }
  static getDerivedStateFromProps(p: { at: string }, s: { at: string }) { return p.at === s.at ? null : { broken: false, at: p.at } }
  render() { return this.state.broken ? <div className="notice bad" role="alert"><div><p>This screen broke. The rest of Swellmark still works.</p><button className="button" onClick={() => location.reload()}>Reload</button></div></div> : this.props.children }
}

function route(url: URL): [ReactNode, string] {
  const p = url.pathname
  const rest = (s: string) => decodeURIComponent(p.slice(s.length))
  if (p.startsWith('/video/')) return [<VideoPage key={p} id={rest('/video/')} />, 'Video']
  if (p.startsWith('/channel/')) return [<Channel key={p} id={rest('/channel/')} />, 'Channel']
  switch (p) {
    case '/': return [<Overview />, 'Overview']
    case '/audit': return [<Audit />, 'Audit']
    case '/timing': return [<Timing />, 'Best time']
    case '/keywords': return [<Keywords q={url.searchParams.get('q') ?? ''} />, 'Keywords']
    case '/standouts': return [<Standouts />, 'Standouts']
    case '/trending': return [<Trending />, 'Trending']
    case '/channels': return [<Channels />, 'Channels']
    case '/workshop': return [<Workshop topic={url.searchParams.get('topic') ?? ''} />, 'Workshop']
    case '/thumbnail': return [<Thumbnail />, 'Thumbnail']
    case '/voiceover': return [<VoicePage />, 'Voiceover']
    case '/tiktok': return [<TikTokFind />, 'TikTok']
    case '/tiktok/post': return [<TikTokPost />, 'Post to TikTok']
    case '/upload': return [<UploadPage />, 'Upload']
    case '/coach': return [<Coach />, 'Coach']
    case '/settings': return [<Settings />, 'Settings']
    case '/about': return [<About />, 'About']
    default: return [<Page title="Page not found"><Link className="button" to="/">Go to Overview</Link></Page>, 'Not found']
  }
}

function App() {
  const url = useUrl()
  const { data: status, error, reload } = useApi<Status>('/api/status')
  const sheet = useRef<HTMLDialogElement>(null)
  const [view, title] = route(url)
  useEffect(() => { document.title = `${title} · Swellmark`; reload() }, [title, url.pathname, reload])
  const logo = <Link to="/" className="logo"><img src="/logo.svg" alt="" width={30} height={30} />Swellmark</Link>
  return <>
    <a className="skip" href="#main">Skip to content</a>
    <aside className="side">{logo}<nav aria-label="Main"><NavLinks path={url.pathname} /></nav></aside>
    <div className="body">
      <div className="top"><span className="top-logo">{logo}</span><Finder /><Refresh /></div>
      <RefreshProblem />
      {status?.desktop && <UpdateBar />}
      {status?.demo && <p className="sample-bar"><b>Sample data.</b> These {status.tiktok.stats && 'YouTube '}channels, videos and numbers are made up. <Link to="/settings">Connect YouTube</Link></p>}
      <main id="main" tabIndex={-1}>
        {error ? <Problem error={error} retry={reload} /> : status ? <StatusContext value={{ status, reload }}><Guard at={url.href}>{view}</Guard></StatusContext> : <Loading />}
      </main>
      <footer>{status && !status.demo && 'Video and channel data from YouTube. '}{status?.tiktok.stats && 'Your TikTok numbers from TikTok. '}Swellmark is independent and not made or endorsed by YouTube or TikTok. <Link to="/about">About and privacy</Link></footer>
    </div>
    <nav className="tabbar" aria-label="Quick">{TABS.map(([to, label, Icon]) => <Link key={to} to={to} aria-current={url.pathname === to ? 'page' : undefined}><Icon aria-hidden />{label}</Link>)}<button aria-current={!TABS.some(([to]) => to === url.pathname) || undefined} onClick={() => sheet.current?.showModal()}><Menu aria-hidden />More</button></nav>
    <dialog ref={sheet} className="sheet" aria-label="All pages" onClick={(e) => { if (e.target === e.currentTarget) sheet.current?.close() }}><div><button className="icon" aria-label="Close" onClick={() => sheet.current?.close()}><X aria-hidden /></button><NavLinks path={url.pathname} onGo={() => sheet.current?.close()} /></div></dialog>
  </>
}

createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>)
