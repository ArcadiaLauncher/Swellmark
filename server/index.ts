import { serve } from '@hono/node-server'
import { app } from './app.ts'
import { config } from './config.ts'
import { noteTikTokDaily } from './tiktok.ts'

// 127.0.0.1 keeps the app off your network: only this computer can open it.
const server = serve({ fetch: app.fetch, port: config.port, hostname: '127.0.0.1' }, () => {
  noteTikTokDaily()
  console.log(`Swellmark is running at http://localhost:${config.port}${config.demo ? '  (sample data)' : ''}`)
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${config.port} is already in use. Swellmark may already be open, or set PORT in .env.local.` : e)
  process.exit(1)
})
