import { mkdtempSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import path from 'node:path'

export const temp = () => mkdtempSync(path.join(tmpdir(), 'swellmark-test-'))
export async function fake(handler: (req: IncomingMessage, body: Buffer, res: ServerResponse) => void) {
  const srv = createServer((req, res) => {
    const parts: Buffer[] = []
    req.on('data', (d) => parts.push(d)).on('end', () => handler(req, Buffer.concat(parts), res))
  })
  await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r))
  return { base: `http://127.0.0.1:${(srv.address() as AddressInfo).port}`, close: () => { srv.closeAllConnections(); srv.close() } }
}
export const json = (res: ServerResponse, x: unknown, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)) }
