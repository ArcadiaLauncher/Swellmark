// Keeps the installed app up to date from this project's GitHub releases.
// It downloads quietly, then installs when the user restarts from the bar in the app or simply closes it.
import { app as desktop } from 'electron'
import updater from 'electron-updater'
import type { Update } from '../shared/types.ts'

const HOUR = 3_600_000
export const update: Update = { version: desktop.getVersion(), state: desktop.isPackaged ? 'current' : 'off', next: null, percent: 0 }

export function checkForUpdate() {
  if (update.state !== 'current' && update.state !== 'failed') return // off, busy, or already downloaded
  update.state = 'checking'
  updater.autoUpdater.checkForUpdates().catch(() => {}) // the error event below reports it
}
export function startUpdates() {
  if (update.state === 'off') return
  const a = updater.autoUpdater
  a.logger = null
  a.allowDowngrade = false
  a.allowPrerelease = false // a preview copy still moves on to the next real release
  a.on('update-available', (i) => { update.state = 'downloading'; update.next = i.version; update.percent = 0 })
  a.on('download-progress', (p) => { update.percent = Math.round(p.percent) })
  a.on('update-not-available', () => { update.state = 'current' })
  a.on('update-downloaded', (i) => { update.state = 'ready'; update.next = i.version })
  a.on('error', (e) => { if (update.state !== 'ready') update.state = 'failed'; console.error('Update:', e.message.slice(0, 300)) })
  checkForUpdate()
  setInterval(checkForUpdate, HOUR)
}
/** Installs and opens the new version. Call it once the window is closed. */
export function installAndReopen() {
  updater.autoUpdater.quitAndInstall(true, true)
  // Only still running if the installer could not start. Come back as we were instead of vanishing.
  setTimeout(() => { desktop.relaunch(); desktop.exit() }, 5000)
}
