<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Run and deploy your AI Studio app

This contains everything you need to run your app locally.

View your app in AI Studio: https://ai.studio/apps/39ffbc7e-987b-42c0-b010-81bf66c151d3

## Run Locally

**Prerequisites:**  Node.js


1. Install dependencies:
   `npm install`
2. Set the `GEMINI_API_KEY` in [.env.local](.env.local) to your Gemini API key
3. Run the app:
   `npm run dev`

## Online play

The server for playing against real people lives in `worker/`. It runs the same rules as the
phone (`src/app/game/duel-rules.ts`, through `duel-engine.ts`), only under `/api/*`
(`run_worker_first` in `wrangler.json`), so page loads stay free static files. It must stay
inside the Cloudflare free tier, which the account shares with other apps: every cap is in
`worker/limits.ts`, and `public/online.json` (`"enabled": false`) keeps every phone offline.

Test it locally:

```bash
npx wrangler dev --port 8787 --var ALLOW_TEST_ENGINE:1
node scripts/online-bots.mjs   # clear .wrangler/state first
node scripts/online-duel.mjs   # a real duel against the computer
```

Matches normally run in the host's browser, and the others connect straight to it with WebRTC
(`src/app/online/direct-*.ts`). The lobby only helps the phones find each other. If a guest cannot
get through, the room moves to the server before the match starts. Both places run the same
`src/app/online/room-core.ts`. Set `"direct": false` in `public/online.json` to run every match on
the server.

In the app, online play sits under "Spela online" on the title screen. While `online.json` is
off, add `?online=1` to the address to test it (allowed while `"testing": true`). Set both
`enabled` and `testing` to false to stop every phone from connecting.
