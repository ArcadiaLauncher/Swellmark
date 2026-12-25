import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Hono, type Context } from 'hono'
import { z } from 'zod'
import { checklist, TIKTOK_PIECE } from '../shared/metrics.ts'
import { coach, coachInput, critique, helper, helperInput } from './ai.ts'
import { AppError, config, ROOT } from './config.ts'
import { demoAvatar, demoSource, demoThumb } from './demo.ts'
import { disconnect, finishSignIn, signInUrl } from './google.ts'
import { saveKeys } from './keys.ts'
import { qwenState } from './qwen.ts'
import * as s from './service.ts'
import { checkDraft, disconnectTikTok, dropTikTok, finishTikTokSignIn, savedTikToks, saveTikTok, sendPiece, startDraft, tiktokDrafts, tiktokSignInUrl, tiktokWant } from './tiktok.ts'
import { checkUpload, CHUNK, listUploads, parseDetails, sendChunk, setThumbnail, setVisibility, startUpload } from './uploads.ts'
import { checkVoiceover, deleteVoiceover, getPack, readVoiceover, startVoiceover, voiceState } from './voice.ts'

export const app = new Hono()
const DIST = path.join(ROOT, 'dist')
const HOSTS = () => [`localhost:${config.port}`, `127.0.0.1:${config.port}`]

app.use('*', async (c, next) => {
  // Only this computer's own pages may talk to the app: other websites are turned away.
  if (!HOSTS().includes(c.req.header('host') ?? '')) return c.text('Wrong host', 403)
  const p = c.req.path
  if (p.startsWith('/api/')) {
    const origin = c.req.header('origin')
    const site = c.req.header('sec-fetch-site')
    const own = (!origin || HOSTS().some((h) => origin === `http://${h}`)) && (!site || site === 'same-origin' || site === 'none')
    const extension = p.startsWith('/api/ext/') && c.req.header('x-swellmark-extension') === '1' && (!origin || /^(chrome|moz)-extension:\/\//.test(origin))
    if (p.startsWith('/api/ext/') ? !extension : !own) return c.json({ error: { code: 'forbidden', message: 'Not allowed from there.' } }, 403)
  }
  await next()
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'same-origin')
  c.header('X-Frame-Options', 'DENY')
  if (!p.startsWith('/demo/')) c.header('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob: https://i.ytimg.com https://yt3.ggpht.com https://yt3.googleusercontent.com https://*.tiktokcdn.com https://*.tiktokcdn-us.com https://*.tiktokcdn-eu.com; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
})
app.onError((e, c) => {
  if (e instanceof AppError) return c.json({ error: { code: e.code, message: e.message } }, e.status)
  if (e instanceof z.ZodError) return c.json({ error: { code: 'bad_input', message: e.issues[0].message } }, 400)
  console.error(e)
  return c.json({ error: { code: 'server', message: 'Something broke inside Swellmark. The details are in swellmark.log in the Swellmark folder, or in the terminal it runs in.' } }, 500)
})

const q = (c: Context, k: string) => c.req.query(k) ?? ''
const body = async (c: Context): Promise<unknown> => c.req.json().catch(() => { throw new AppError('bad_input', 'That request could not be read.') })
const ref = z.object({ ref: z.string().trim().min(2, 'Enter an @handle or a channel link.').max(300) })

app.get('/api/status', async (c) => c.json(await s.status()))
app.post('/api/keys', async (c) => { await saveKeys(await body(c)); return c.json({ ok: true }) })
app.get('/api/keyword', async (c) => c.json(await s.keyword(q(c, 'q'))))
app.get('/api/keywords', (c) => c.json(s.savedKeywords()))
app.post('/api/keywords', async (c) => { s.saveKeyword(z.object({ q: z.string().trim().min(1).max(100) }).parse(await body(c)).q); return c.json(s.savedKeywords()) })
app.delete('/api/keywords', (c) => { s.dropKeyword(q(c, 'q')); return c.json(s.savedKeywords()) })
app.get('/api/video', async (c) => c.json(await s.video(q(c, 'id'), q(c, 'keyword'))))
app.get('/api/channel', async (c) => c.json(await s.channelReport((await s.findChannel(q(c, 'ref'))).id)))
app.get('/api/tracked', async (c) => c.json(await s.trackedChannels()))
app.post('/api/tracked', async (c) => c.json(await s.track(ref.parse(await body(c)).ref)))
app.delete('/api/tracked', (c) => { s.untrack(q(c, 'id')); return c.json({ ok: true }) })
app.get('/api/standouts', async (c) => c.json(await s.standouts(Number(q(c, 'days')) || 90, Number(q(c, 'min')) || 2)))
app.get('/api/alerts', async (c) => c.json(await s.alerts()))
app.post('/api/alerts/seen', async (c) => { s.markSeen(z.object({ ids: z.array(z.string()).max(500) }).parse(await body(c)).ids); return c.json({ ok: true }) })
app.get('/api/trending', async (c) => c.json(await s.trending(q(c, 'topic'), Math.min(30, Number(q(c, 'days')) || 7), /^\d*$/.test(q(c, 'category')) ? q(c, 'category') : '', /^[A-Z]{2}$/.test(q(c, 'region')) ? q(c, 'region') : 'US')))
app.get('/api/dashboard', async (c) => c.json(await s.dashboard()))
app.post('/api/my-channel', async (c) => { const ch = await s.findChannel(ref.parse(await body(c)).ref); s.setMyChannel(ch); return c.json(ch) })
app.get('/api/audit', async (c) => c.json(await s.auditOf(q(c, 'id') || undefined)))
app.get('/api/timing', async (c) => c.json(await s.timing(q(c, 'tz') || 'UTC', q(c, 'id') || undefined)))
app.post('/api/checklist', async (c) => c.json(checklist(z.object({ title: z.string(), description: z.string(), tags: z.array(z.string()), isShort: z.boolean().optional(), keyword: z.string().optional() }).parse(await body(c)))))

app.get('/api/qwen', async (c) => c.json(await qwenState()))
app.post('/api/ai/helper', async (c) => { const i = helperInput.parse(await body(c)); return c.json(await helper(i, await s.aiContext(i.keyword), c.req.raw.signal)) })
app.post('/api/ai/thumbnail', async (c) => {
  const i = z.object({ image: z.string().max(7_000_000, 'That picture is too large to review.'), type: z.enum(['image/jpeg', 'image/png', 'image/webp']), title: z.string().max(200) }).parse(await body(c))
  return c.json(await critique(i.image, i.type, i.title, c.req.raw.signal))
})
app.post('/api/ai/coach', async (c) => {
  const input = coachInput.parse(await body(c))
  const stop = new AbortController()
  c.req.raw.signal.addEventListener('abort', () => stop.abort())
  const gen = coach(input, await s.aiContext(), stop.signal)
  const first = await gen.next() // problems before the first word become a normal error message
  const enc = new TextEncoder()
  return c.body(new ReadableStream({
    start: (ctl) => { if (!first.done) ctl.enqueue(enc.encode(first.value)) },
    async pull(ctl) {
      try { const n = await gen.next(); if (n.done) ctl.close(); else ctl.enqueue(enc.encode(n.value)) } catch (e) { ctl.enqueue(enc.encode(`\n\n${(e as Error).message}`)); ctl.close() }
    },
    async cancel() { stop.abort(); await gen.return(undefined) },
  }), 200, { 'Content-Type': 'text/plain; charset=utf-8' })
})

app.get('/api/uploads', (c) => c.json({ chunk: CHUNK, uploads: listUploads() }))
app.post('/api/uploads', async (c) => {
  const b = z.object({ details: z.unknown(), name: z.string().min(1), size: z.number().int().nonnegative() }).parse(await body(c))
  return c.json(await startUpload(parseDetails(b.details), b))
})
app.get('/api/uploads/:id', async (c) => c.json(await checkUpload(c.req.param('id'))))
app.put('/api/uploads/:id', async (c) => {
  if (Number(c.req.header('content-length') ?? 0) > CHUNK) throw new AppError('bad_chunk', 'That piece of the file is too large.')
  return c.json(await sendChunk(c.req.param('id'), Number(q(c, 'start')), new Uint8Array(await c.req.arrayBuffer())))
})
app.post('/api/videos/:id/thumbnail', async (c) => { await setThumbnail(c.req.param('id'), new Uint8Array(await c.req.arrayBuffer()), c.req.header('content-type') ?? ''); return c.json({ ok: true }) })
app.post('/api/videos/:id/visibility', async (c) => {
  const b = z.object({ privacy: z.enum(['private', 'unlisted', 'public']), publishAt: z.string().optional() }).parse(await body(c))
  await setVisibility(c.req.param('id'), b.privacy, b.publishAt)
  return c.json({ ok: true })
})

// --- TikTok ---
app.get('/api/tiktok/me', async (c) => c.json(await s.tiktokDashboard()))
app.get('/api/tiktok/audit', async (c) => c.json(await s.tiktokAuditOf()))
app.get('/api/tiktok/timing', async (c) => c.json(await s.tiktokTiming(q(c, 'tz') || 'UTC')))
app.get('/api/tiktok/saved', (c) => c.json(savedTikToks()))
app.post('/api/tiktok/saved', async (c) => { const b = z.object({ link: z.string().max(1000), note: z.string().max(500).optional() }).parse(await body(c)); return c.json(await saveTikTok(b.link, b.note)) })
app.delete('/api/tiktok/saved', (c) => { dropTikTok(q(c, 'id')); return c.json({ ok: true }) })
app.get('/api/tiktok/drafts', (c) => c.json(tiktokDrafts()))
app.post('/api/tiktok/drafts', async (c) => c.json(await startDraft(z.object({ name: z.string().min(1), size: z.number().int().nonnegative() }).parse(await body(c)))))
app.get('/api/tiktok/drafts/:id', async (c) => c.json(await checkDraft(c.req.param('id'))))
app.put('/api/tiktok/drafts/:id', async (c) => {
  if (Number(c.req.header('content-length') ?? 0) > 2 * TIKTOK_PIECE) throw new AppError('bad_chunk', 'That piece of the file is too large.')
  return c.json(await sendPiece(c.req.param('id'), Number(q(c, 'start')), new Uint8Array(await c.req.arrayBuffer())))
})
app.post('/api/tiktok/disconnect', async (c) => { await disconnectTikTok(); return c.json({ ok: true }) })

// --- Voiceovers ---
app.get('/api/voice', async (c) => c.json(await voiceState()))
app.post('/api/voice/pack', async (c) => { await getPack(); return c.json({ ok: true }) })
app.post('/api/voice', async (c) => { const b = z.object({ text: z.string(), voice: z.string().min(1, 'Pick a voice.').max(100) }).parse(await body(c)); return c.json(await startVoiceover(b.text, b.voice)) })
app.get('/api/voice/jobs/:id', async (c) => c.json(await checkVoiceover(c.req.param('id'))))
app.get('/api/voice/file', async (c) => c.body(new Uint8Array(await readVoiceover(q(c, 'name'))), 200, { 'Content-Type': 'audio/wav' }))
app.delete('/api/voice/file', async (c) => { await deleteVoiceover(q(c, 'name')); return c.json({ ok: true }) })

app.get('/api/export', (c) => c.json(s.exportData(), 200, { 'Content-Disposition': 'attachment; filename="swellmark-data.json"' }))
app.post('/api/google/check', async (c) => { await s.linkSignedInChannel(); return c.json({ ok: true }) })
app.post('/api/google/disconnect', async (c) => { await disconnect(); s.setMyChannel(null); return c.json({ ok: true }) })
app.post('/api/wipe', async (c) => { await Promise.all([disconnect(), disconnectTikTok()]); s.wipe(); return c.json({ ok: true }) })

app.get('/auth/google', (c) => c.redirect(signInUrl()))
app.get('/auth/callback', async (c) => {
  try {
    if (q(c, 'error')) throw new AppError('google_sign_in', 'Google sign-in was cancelled.')
    await finishSignIn(q(c, 'code'), q(c, 'state'))
    await s.linkSignedInChannel()
    return c.redirect('/settings?google=connected')
  } catch (e) { return c.redirect(`/settings?google_error=${encodeURIComponent(e instanceof AppError ? e.message : 'Sign-in failed.')}`) }
})

app.get('/auth/tiktok', (c) => c.redirect(tiktokSignInUrl(tiktokWant(q(c, 'for')))))
app.get('/auth/tiktok/callback', async (c) => {
  try {
    if (q(c, 'error')) throw new AppError('tiktok_sign_in', q(c, 'error') === 'access_denied' ? 'TikTok sign-in was cancelled.' : `TikTok refused the sign-in: ${(q(c, 'error_description') || q(c, 'error')).slice(0, 200)}`)
    await finishTikTokSignIn(q(c, 'code'), q(c, 'state'))
    return c.redirect('/settings?tiktok=connected')
  } catch (e) { return c.redirect(`/settings?tiktok_error=${encodeURIComponent(e instanceof AppError ? e.message : 'Sign-in failed.')}`) }
})

// --- Browser extension ---
app.get('/api/ext/video', async (c) => {
  // With sample data a real video has no match, so the panel shows a made-up one, labelled as such.
  const id = config.demo && !q(c, 'id').startsWith('demo-') ? (await demoSource.uploads('demo-lowtide', 1))[0].id : q(c, 'id')
  return c.json({ ...(await s.video(id)), demo: config.demo })
})
app.get('/api/ext/keyword', async (c) => { const r = await s.keyword(q(c, 'q')); return c.json({ query: r.query, scores: r.scores, related: r.related.slice(0, 8), demo: config.demo }) })
app.post('/api/ext/track', async (c) => c.json(await s.track(ref.parse(await body(c)).ref)))
app.all('/api/*', () => { throw new AppError('not_found', 'No such address.', 404) })

const svg = (c: Context, x: string) => c.body(x, 200, { 'Content-Type': 'image/svg+xml', 'Cache-Control': 'max-age=3600', 'Content-Security-Policy': "default-src 'none'" })
app.get('/demo/thumb/:file', async (c) => { const id = c.req.param('file').replace(/\.svg$/, ''); return svg(c, demoThumb(id, (await demoSource.videos([id]))[0]?.title ?? 'Sample')) })
app.get('/demo/avatar/:file', (c) => svg(c, demoAvatar(c.req.param('file').replace(/\.svg$/, ''))))

const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' }
app.get('*', async (c) => {
  const file = path.normalize(path.join(DIST, decodeURIComponent(c.req.path)))
  const ext = path.extname(file)
  if (TYPES[ext] && file.startsWith(DIST + path.sep)) {
    const data = await readFile(file).catch(() => null)
    return data ? c.body(new Uint8Array(data), 200, { 'Content-Type': TYPES[ext], 'Cache-Control': c.req.path.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache' }) : c.text('Not found', 404)
  }
  const html = await readFile(path.join(DIST, 'index.html'), 'utf8').catch(() => '<p>Run <code>npm start</code> to build the app first.</p>')
  return c.html(html, 200, { 'Cache-Control': 'no-cache' })
})
