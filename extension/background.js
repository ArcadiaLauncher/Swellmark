// The only part that talks to the Swellmark app. It accepts three fixed requests and nothing else.
const APP = 'http://localhost:4310'
const call = async (path, init = {}) => {
  let res
  try { res = await fetch(APP + path, { ...init, headers: { 'X-Swellmark-Extension': '1', 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(20000) }) }
  catch { return { error: 'Start the Swellmark app on this computer, then try again.' } }
  const data = await res.json().catch(() => null)
  return res.ok ? { data } : { error: data?.error?.message ?? 'Swellmark could not answer.' }
}
const enc = encodeURIComponent
chrome.runtime.onMessage.addListener((m, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return
  const run = {
    video: () => call(`/api/ext/video?id=${enc(m.value)}`),
    keyword: () => call(`/api/ext/keyword?q=${enc(m.value)}`),
    track: () => call('/api/ext/track', { method: 'POST', body: JSON.stringify({ ref: m.value }) }),
  }[m.kind]
  if (!run || typeof m.value !== 'string') return
  run().then(reply)
  return true
})
chrome.action.onClicked.addListener(() => chrome.tabs.create({ url: APP }))
