# Deploying to Render

One Node web service serves the built client and Socket.IO on the same origin.

- Build: `npm ci --include=dev && npm run build` (type-checks, then `vite build` into `dist/`)
- Start: `npm start` (`tsx server/index.ts`, listens on `$PORT`, serves `dist/`)
- Health check: `/healthz`
- Run locally the same way: `npm run build && PORT=3099 npm start`, then open http://localhost:3099

## Things to know
- **One instance only.** Rooms live in memory. Two instances would each have different rooms and
  players would randomly "not find" their room. `render.yaml` pins `numInstances: 1`; never scale out.
- **Restarts and deploys end all games.** There is no database. Redeploy when nobody is playing.
- **Free plan sleeps** after ~15 min without traffic, and a sleeping service has lost its rooms.
  Use a paid instance for games that must survive idle periods.
- **Client IP for rate limiting.** `TRUST_PROXY_HOPS=1` means "one proxy (Render) is in front of me".
  The server then takes the X-Forwarded-For entry that proxy added (counted from the right). Anything a
  client puts at the left of that header is ignored. With the variable unset (local dev) the header is
  ignored completely. Verify after the first deploy: set `DEBUG_CLIENT_IP=1`, join once, read the log line
  `[ip] resolved=… peer=… xff=…`, check `resolved` is your public IP and not a Render/internal address,
  then remove `DEBUG_CLIENT_IP`. If `resolved` is wrong, change the hop count.
- Optional env: `ALLOWED_ORIGIN` (only if the client is ever hosted on a different origin), `PORT` (Render sets it).
