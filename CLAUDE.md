# Swellmark

Local-first YouTube growth tool. TypeScript, Node 22.13+, Hono, `node:sqlite`, React, Vite. See `docs/PLAN.md` and `docs/decisions.md`.

- Run: `npm start` (http://localhost:4310). Checks: `npm run check`, then the test file that covers your change: `npx tsx --test tests/<name>.test.ts`.
- Every formula lives in `shared/metrics.ts` as a pure function with a test. If one changes, update its on-screen explanation.
- Web, extension and Claude tools all go through `server/service.ts`. Do not add a second path to YouTube.
- Posting to YouTube and TikTok goes through `server/buffer.ts` only. Never repeat Buffer's post step automatically, and never send an AI-content answer.
- Every YouTube call must be cached and counted (`spend`). Use official APIs only, never scraping.
- TikTok's numbers go through `server/tiktok.ts` and Voicebox through `server/voice.ts`. None of these, posting included, is sample data, so say so in tool text.
- `desktop/` is the Windows app. It runs the same server code without a web server. Pushing a `v*` tag updates every installed copy: only with the user's yes.
- Custom scores must respect `config.scores` and be labelled as Swellmark estimates.
- Never read, print or commit `.env.local`, `data/` or `voiceovers/`. Tests must not touch the real network.
- Do not copy names, wording, artwork or layouts from other products.
