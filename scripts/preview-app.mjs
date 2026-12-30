// npm run preview:app -- 0.11.0: builds an installer for the owner's own computer, to try before that version is released.
// It installs over their Swellmark and uses their real keys and data. Nothing is uploaded, and nobody else gets it.
// Its version is 0.11.0-preview.N, which is older than 0.11.0, so the real release replaces it by itself.
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), OUT = path.join(ROOT, 'release', 'preview')
const next = process.argv[2] ?? '', now = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version
const num = (v) => v.split('.').reduce((n, x) => n * 1000 + Number(x), 0)
if (!/^\d+\.\d+\.\d+$/.test(next) || num(next) <= num(now)) { console.error(`Give the version this will become, above ${now}: npm run preview:app -- 0.11.0`); process.exit(1) }
const made = existsSync(OUT) ? readdirSync(OUT).flatMap((f) => { const m = f.match(/^Swellmark-Setup-(.+)-preview\.(\d+)\.exe$/); return m?.[1] === next ? [Number(m[2])] : [] }) : []
const version = `${next}-preview.${Math.max(0, ...made) + 1}`
const run = (...args) => { const r = spawnSync(process.execPath, args, { cwd: ROOT, stdio: 'inherit' }); if (r.status) process.exit(r.status) }
run('node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn')
run('desktop/build.mjs')
run('node_modules/electron-builder/cli.js', '--win', 'nsis', '--publish', 'never', `-c.extraMetadata.version=${version}`, '-c.detectUpdateChannel=false', '-c.directories.output=release/preview')
console.log(`\nReady: ${path.join(OUT, `Swellmark-Setup-${version}.exe`)}`)
