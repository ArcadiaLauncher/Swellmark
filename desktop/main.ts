// The desktop app. Its window talks to the server code directly through swellmark://app, with no web server between.
// A small listener on this computer remains for two things that need one: the sign-in reply from Google or TikTok and the browser extension.
import './home.ts'
import { app as desktop, BrowserWindow, dialog, Menu, nativeTheme, protocol, screen, session, shell } from 'electron'
import { serve } from '@hono/node-server'
import { spawn } from 'node:child_process'
import { appendFileSync, copyFileSync, existsSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { format } from 'node:util'
import { app as server } from '../server/app.ts'
import { config, ENV_FILE, forgetEnvFile, HOME, ROOT } from '../server/config.ts'
import { signInUrl } from '../server/google.ts'
import { tiktokSignInUrl, tiktokWant } from '../server/tiktok.ts'
import { caught, startCatch, stopCatch } from './catch.ts'
import { checkForUpdate, installAndReopen, startUpdates, update } from './update.ts'

const APP = 'swellmark://app'
const LOCAL = `localhost:${config.port}`
let win: BrowserWindow | null = null
let restarting = false

// --- Log file: a desktop app has no terminal to print to ---
const LOG = path.join(HOME, 'swellmark.log')
if (existsSync(LOG) && statSync(LOG).size > 1_000_000) rmSync(LOG)
console.error = (...a: unknown[]) => { try { appendFileSync(LOG, `${new Date().toISOString()} ${format(...a)}\n`) } catch { /* a full disk must not stop the app */ } }
process.on('unhandledRejection', (e) => console.error(e))

// --- Requests from the window ---
function openKeys() {
  if (!existsSync(ENV_FILE)) copyFileSync(path.join(ROOT, '.env.example'), ENV_FILE)
  spawn('notepad.exe', [ENV_FILE], { detached: true, stdio: 'ignore' }).on('error', console.error).unref()
}
const ACTIONS: Record<string, () => void> = {
  '/api/desktop/videos': () => void shell.openPath(config.uploadFolder),
  '/api/desktop/voiceovers': () => void shell.openPath(config.voiceFolder),
  '/api/desktop/restart': () => { restarting = true; setTimeout(() => win?.close(), 100) },
  '/api/desktop/update': checkForUpdate,
  '/api/desktop/catch/google': () => startCatch('google'),
  '/api/desktop/catch/youtube': () => startCatch('youtube'),
  '/api/desktop/catch/claude': () => startCatch('claude'),
  '/api/desktop/catch/stop': stopCatch,
}
async function answer(req: Request): Promise<Response> {
  const url = new URL(req.url)
  if (url.host !== 'app') return new Response('Not found', { status: 404 })
  if (req.method === 'POST' && ACTIONS[url.pathname]) { ACTIONS[url.pathname](); return Response.json({ ok: true }) }
  if (url.pathname === '/api/desktop/update') return Response.json(update)
  if (url.pathname === '/api/desktop/catch') return Response.json(caught)
  const headers = new Headers(req.headers)
  for (const h of ['origin', 'referer', 'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest']) headers.delete(h)
  headers.set('host', LOCAL)
  const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await req.arrayBuffer()
  return server.fetch(new Request(`http://${LOCAL}${url.pathname}${url.search}`, { method: req.method, headers, body, signal: req.signal }))
}

// --- The listener for Google sign-in and the browser extension ---
const page = (title: string, text: string) => new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Swellmark</title><style>body{font:18px/1.5 system-ui;display:grid;place-content:center;min-height:90vh;margin:0 24px;text-align:center;color-scheme:light dark}</style><h1>${title}</h1><p>${text}</p></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer' } })
async function listen(req: Request): Promise<Response> {
  const url = new URL(req.url)
  if (url.pathname.startsWith('/api/ext/')) return server.fetch(req)
  if (url.pathname === '/auth/callback' || url.pathname === '/auth/tiktok/callback') {
    const to = (await server.fetch(req)).headers.get('location')
    if (!to) return new Response('Not allowed', { status: 403 })
    show(); void win?.loadURL(APP + to)
    return to.includes('_error=') ? page('Sign-in did not finish', 'Swellmark shows what went wrong. You can close this tab.') : page('You are signed in', 'Go back to Swellmark. You can close this tab.')
  }
  // Links in the extension's panel. Only a real click counts, so a website cannot steer the app by itself.
  if (req.method === 'GET' && req.headers.get('host') === LOCAL && req.headers.get('sec-fetch-user') === '?1' && /^\/(video|channel|keywords|settings)(\/|$)/.test(url.pathname)) {
    show(); void win?.webContents.executeJavaScript(`history.pushState(null, '', ${JSON.stringify(url.pathname + url.search)}); dispatchEvent(new PopStateEvent('popstate')); 0`)
    return page('Opened in Swellmark', 'You can close this tab.')
  }
  return new Response('Swellmark is a desktop app. Open it from the Start menu.', { status: 404 })
}

// --- Window ---
const STATE = path.join(desktop.getPath('userData'), 'window.json')
function savedPlace(): { x?: number; y?: number; width: number; height: number; maximized?: boolean } {
  try {
    const s = JSON.parse(readFileSync(STATE, 'utf8'))
    const seen = screen.getAllDisplays().some(({ workArea: a }) => s.x + 100 > a.x && s.x < a.x + a.width - 100 && s.y >= a.y - 10 && s.y < a.y + a.height - 100)
    if (seen && s.width >= 380 && s.height >= 400) return s
  } catch { /* first run */ }
  const a = screen.getPrimaryDisplay().workAreaSize
  return { width: Math.min(1360, a.width), height: Math.min(900, a.height) }
}
function show() {
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.show(); win.focus()
}
const outside = (url: string) => { if (/^https:\/\//.test(url)) void shell.openExternal(url) }

function createWindow() {
  const { maximized, ...place } = savedPlace()
  const w = win = new BrowserWindow({
    ...place, minWidth: 380, minHeight: 400, show: false, title: 'Swellmark', autoHideMenuBar: true,
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#0d181b' : '#e9eeed',
    webPreferences: { contextIsolation: true, sandbox: true, nodeIntegration: false },
  })
  w.once('ready-to-show', () => { if (maximized) w.maximize(); w.show() })
  w.on('close', () => { try { writeFileSync(STATE, JSON.stringify({ ...w.getNormalBounds(), maximized: w.isMaximized() })) } catch (e) { console.error(e) } })
  w.on('closed', () => { win = null })
  w.on('app-command', (_e, c) => { const h = w.webContents.navigationHistory; if (c === 'browser-backward') h.goBack(); if (c === 'browser-forward') h.goForward() })
  w.webContents.on('will-prevent-unload', (e) => {
    const stop = dialog.showMessageBoxSync(w, { type: 'warning', message: 'An upload is still going.', detail: 'If you leave now it stops. You can continue it later from the Upload page.', buttons: ['Stay', 'Leave'], defaultId: 0, cancelId: 0, noLink: true })
    if (stop === 1) e.preventDefault() // lets the window close
    else restarting = false
  })
  w.webContents.on('will-navigate', (e) => {
    const url = new URL(e.url)
    if (url.protocol !== 'swellmark:') { e.preventDefault(); outside(e.url); return }
    const site = { '/auth/google': 'google', '/auth/tiktok': 'tiktok' }[url.pathname]
    if (!site) return
    // Google only allows signing in from a real browser, not from a window inside an app. TikTok gets the same.
    e.preventDefault()
    try { outside(site === 'google' ? signInUrl() : tiktokSignInUrl(tiktokWant(url.searchParams.get('for')))) } catch (err) { void w.loadURL(`${APP}/settings?${site}_error=${encodeURIComponent((err as Error).message)}`) }
  })
  w.webContents.setWindowOpenHandler(({ url }) => { outside(url); return { action: 'deny' } })
  w.webContents.on('context-menu', (_e, p) => {
    if (p.isEditable) Menu.buildFromTemplate([{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]).popup({ window: w })
    else if (p.selectionText) Menu.buildFromTemplate([{ role: 'copy' }]).popup({ window: w })
  })
  void w.loadURL(`${APP}/${process.argv.includes('--settings') ? 'settings' : ''}`) // a restart comes from Settings, so it goes back there
}
const back = (d: 'goBack' | 'goForward') => () => win?.webContents.navigationHistory[d]()
const menu = Menu.buildFromTemplate([
  { label: '&File', submenu: [{ label: 'Open videos folder', click: ACTIONS['/api/desktop/videos'] }, { label: 'Open keys file (advanced)', click: openKeys }, { type: 'separator' }, { role: 'quit' }] },
  { role: 'editMenu' },
  { label: '&View', submenu: [{ label: 'Back', accelerator: 'Alt+Left', click: back('goBack') }, { label: 'Forward', accelerator: 'Alt+Right', click: back('goForward') }, { role: 'reload' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
])

// --- Start ---
protocol.registerSchemesAsPrivileged([{ scheme: 'swellmark', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])
desktop.setAppUserModelId('app.swellmark.desktop')
if (!desktop.requestSingleInstanceLock()) desktop.quit()
else {
  desktop.on('second-instance', show)
  desktop.on('window-all-closed', () => { if (restarting && update.state === 'ready') { forgetEnvFile(); installAndReopen() } else desktop.quit() })
  desktop.on('will-quit', () => { forgetEnvFile(); if (restarting && update.state !== 'ready') { desktop.relaunch({ args: [...process.argv.slice(1).filter((a) => a !== '--settings'), '--settings'] }) } })
  void desktop.whenReady().then(() => {
    Menu.setApplicationMenu(menu)
    session.defaultSession.setPermissionRequestHandler((_w, permission, done) => done(permission === 'clipboard-sanitized-write'))
    protocol.handle('swellmark', (req) => answer(req).catch((e) => { console.error(e); return Response.json({ error: { code: 'server', message: 'Something broke inside Swellmark. The details are in swellmark.log in the Swellmark folder.' } }, { status: 500 }) }))
    // 127.0.0.1 keeps it off the network: only this computer can reach it.
    serve({ fetch: listen, port: config.port, hostname: '127.0.0.1', overrideGlobalObjects: false }).on('error', (e: Error) => { config.listening = false; console.error('The sign-in and extension listener could not start:', e.message) })
    createWindow()
    startUpdates()
  })
}
