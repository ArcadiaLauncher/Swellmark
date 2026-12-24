// Bundles the desktop app and Claude's tools, so the installer needs no node_modules.
import { build } from 'esbuild'

await build({
  entryPoints: { main: 'desktop/main.ts', mcp: 'desktop/mcp.ts' },
  outdir: 'desktop-dist', outExtension: { '.js': '.mjs' },
  bundle: true, platform: 'node', format: 'esm', target: 'node22', external: ['electron'], logLevel: 'warning',
  // Some bundled packages still call require().
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
})
