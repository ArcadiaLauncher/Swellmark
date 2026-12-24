// Adds a small panel to YouTube. It reads only the page address (video ID or search words),
// never the page itself. All numbers come from the Swellmark app, which uses YouTube's official API.
(() => {
  if (window.top !== window) return
  const APP = 'http://localhost:4310'
  const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined && k !== false)); return e }
  const num = (x) => (x === null || x === undefined ? 'Hidden' : new Intl.NumberFormat('en-US', { notation: 'compact', maximumSignificantDigits: 3 }).format(x))
  const ask = (kind, value) => new Promise((ok) => {
    try { chrome.runtime.sendMessage({ kind, value }, (r) => ok(chrome.runtime.lastError ? { error: 'Reload this page to reconnect Swellmark.' } : r)) }
    catch { ok({ error: 'Reload this page to reconnect Swellmark.' }) }
  })

  const host = h('swellmark-panel')
  const root = host.attachShadow({ mode: 'closed' })
  root.append(h('style', { textContent: `
    :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483000; color-scheme: light dark }
    * { box-sizing: border-box; margin: 0 }
    .box { width: 300px; max-height: min(560px, 80vh); overflow: auto; font: 14px/1.45 'Segoe UI', system-ui, sans-serif; color: #12262b; background: #fff; border: 1px solid #b9c8c7; border-radius: 10px; box-shadow: 0 6px 24px rgb(0 0 0 / .22) }
    header { display: flex; align-items: center; justify-content: space-between; background: #0c3a42; color: #fff; padding: 4px 6px 4px 14px; font-weight: 700; position: sticky; top: 0 }
    .in { padding: 12px 14px 14px; display: grid; gap: 10px }
    button, a.btn { font-family: 'Segoe UI', system-ui, sans-serif; font-size: 14px; line-height: 1.2; font-weight: 600; min-height: 36px; padding: 0 12px; border-radius: 6px; border: 1px solid #b9c8c7; background: #fff; color: #12262b; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; justify-content: center }
    header button { background: none; border: 0; color: #fff; min-width: 36px; font-size: 18px }
    .open { background: #0c3a42; color: #fff; border: 0; min-height: 44px; border-radius: 22px; padding: 0 18px; box-shadow: 0 3px 12px rgb(0 0 0 / .3) }
    button:focus-visible, a:focus-visible { outline: 3px solid #d9481c; outline-offset: 2px }
    .big { display: flex; gap: 10px; align-items: center } .big b { font-size: 32px; line-height: 1 } .big.high b { color: #a93411 }
    dl { display: grid; grid-template-columns: 1fr auto; gap: 4px 12px } dt, .dim { color: #50666b } dd { font-weight: 700; text-align: right }
    ul { padding: 0; list-style: none; display: grid; gap: 4px } li.no::before { content: 'Fix: '; font-weight: 700; color: #a8231a }
    .row { display: flex; gap: 8px; flex-wrap: wrap } .sample { background: #f4d35e; color: #2b2300; padding: 6px 10px; border-radius: 6px }
    @media (prefers-color-scheme: dark) { .box { background: #15262a; color: #e7f0ef; border-color: #2c444a } .in button, a.btn { background: #1c3136; color: #e7f0ef; border-color: #3a565d } dt, .dim { color: #a0b5b7 } .big.high b { color: #ff9a76 } li.no::before { color: #ff9d92 } }
  ` }))
  const slot = h('div')
  root.append(slot)

  const target = () => {
    const u = new URL(location.href)
    const id = u.pathname === '/watch' ? u.searchParams.get('v') : /^\/shorts\/([\w-]{11})/.exec(u.pathname)?.[1]
    if (id && /^[\w-]{11}$/.test(id)) return { kind: 'video', value: id }
    const q = u.pathname === '/results' && u.searchParams.get('search_query')
    return q ? { kind: 'keyword', value: q.slice(0, 100) } : null
  }
  const link = (path, text) => h('a', { className: 'btn', href: APP + path, target: '_blank', rel: 'noreferrer', textContent: text })
  const facts = (rows) => h('dl', {}, ...rows.filter((r) => r[1] !== null && r[1] !== undefined).flatMap(([a, b]) => [h('dt', { textContent: a }), h('dd', { textContent: b })]))
  const estimate = () => h('p', { className: 'dim', textContent: 'Swellmark estimates, not YouTube data.' })

  function videoView(d) {
    const v = d.video, s = v.scores, fixes = d.checklist.items.filter((i) => !i.ok)
    const track = h('button', { textContent: d.tracked ? 'Tracked' : 'Track channel', disabled: d.tracked })
    track.onclick = async () => { track.disabled = true; const r = await ask('track', v.channelId); track.textContent = r.error ? 'Could not track' : 'Tracked' }
    return [
      s?.multiple != null && h('div', { className: `big ${s.multiple >= 2 ? 'high' : ''}` }, h('b', { textContent: `${s.multiple >= 10 ? Math.round(s.multiple) : s.multiple.toFixed(1)}x` }), h('span', { textContent: 'this channel’s usual views' })),
      facts([['Views', num(v.views)], ['Likes', num(v.likes)], ['Comments', num(v.comments)], ['Tags', String(v.tags.length)], ['Views per hour', s && s.viewsPerHour !== null ? num(s.viewsPerHour) : null], ['Engagement', s && s.engagementPct !== null ? `${s.engagementPct.toFixed(1)}%` : null], ['Checklist', `${d.checklist.items.length - fixes.length} of ${d.checklist.items.length}`]]),
      fixes.length > 0 && h('ul', {}, ...fixes.slice(0, 3).map((f) => h('li', { className: 'no', textContent: f.label }))),
      s ? estimate() : h('p', { className: 'dim', textContent: 'Scores are off for real data. See Settings in the app.' }),
      h('div', { className: 'row' }, link(`/video/${encodeURIComponent(v.id)}`, 'Full scorecard'), track),
    ]
  }
  function keywordView(d) {
    const s = d.scores
    return [
      h('strong', { textContent: d.query }),
      s && h('div', { className: `big ${s.overall >= 65 ? 'high' : ''}` }, h('b', { textContent: s.overall }), h('span', { textContent: 'out of 100 overall' })),
      s && facts([['Demand', `${s.demand}`], ['Competition', `${s.competition}`]]),
      d.related.length > 0 && h('p', { className: 'dim', textContent: `Also try: ${d.related.slice(0, 5).map((r) => r.term).join(', ')}` }),
      s ? estimate() : h('p', { className: 'dim', textContent: 'Scores are off for real data. See Settings in the app.' }),
      h('div', { className: 'row' }, link(`/keywords?q=${encodeURIComponent(d.query)}`, 'Full research')),
    ]
  }

  let turn = 0
  function closed(t) {
    const b = h('button', { className: 'open', textContent: t.kind === 'video' ? 'Scorecard' : 'Score this search' })
    b.onclick = () => { localStore(true); open(t) } // nothing is looked up until you ask
    slot.replaceChildren(b)
  }
  // Remembers "keep it open" for videos in this tab. Searches always wait for a click: there are only 100 a day.
  const localStore = (v) => { try { v === undefined || sessionStorage.setItem('swellmark-open', v ? '1' : '0'); return sessionStorage.getItem('swellmark-open') === '1' } catch { return false } }
  async function open(t) {
    const mine = ++turn
    const body = h('div', { className: 'in' }, h('p', { className: 'dim', textContent: 'Looking it up' }))
    body.setAttribute('role', 'status')
    const x = h('button', { textContent: '×', ariaLabel: 'Close Swellmark' })
    x.onclick = () => { turn++; localStore(false); closed(t) }
    slot.replaceChildren(h('section', { className: 'box', ariaLabel: 'Swellmark' }, h('header', {}, h('span', { textContent: 'Swellmark' }), x), body))
    const r = await ask(t.kind, t.value)
    if (mine !== turn) return
    if (r?.data) body.replaceChildren(...[r.data.demo && h('p', { className: 'sample', textContent: 'Sample data, not this page’s real numbers.' }), ...(t.kind === 'video' ? videoView(r.data) : keywordView(r.data))].filter(Boolean))
    else {
      const again = h('button', { textContent: 'Try again' })
      again.onclick = () => open(t)
      body.replaceChildren(h('p', { textContent: r?.error ?? 'No answer from Swellmark.' }), again)
    }
  }

  let last = ''
  function refresh() {
    const t = target(), key = t ? `${t.kind}:${t.value}` : ''
    if (key === last && (host.isConnected || !t)) return
    last = key
    turn++
    if (!t) return host.remove()
    if (!host.isConnected) document.documentElement.append(host)
    if (t.kind === 'video' && localStore()) open(t)
    else closed(t)
  }
  document.addEventListener('yt-navigate-finish', refresh)
  window.addEventListener('popstate', refresh)
  setInterval(refresh, 1000) // YouTube changes pages without reloading
  document.addEventListener('fullscreenchange', () => { host.style.display = document.fullscreenElement ? 'none' : '' })
  refresh()
})()
