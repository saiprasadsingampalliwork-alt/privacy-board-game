import { createApp } from './app';
import { defaultConfig } from './config';

const app = createApp();
app.listen(defaultConfig.port).then((port) => {
  console.log(`Ludo server listening on :${port}`);
});

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    void app.close().then(() => process.exit(0));
  });
}
