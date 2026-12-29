import { fileURLToPath } from 'node:url';
import { createApp } from './app';
import { defaultConfig } from './config';

// Production: one process serves the built client (dist/) and Socket.IO on the same port and origin.
const staticDir = process.env.STATIC_DIR ?? fileURLToPath(new URL('../dist', import.meta.url));
const app = createApp(defaultConfig, undefined, { staticDir });
app.listen(defaultConfig.port).then((port) => {
  console.log(`Ludo server listening on :${port} (client from ${staticDir})`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void app.close().then(() => process.exit(0));
  });
}
