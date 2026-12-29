import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  resolve: { dedupe: ['react', 'react-dom'] },
  server: {
    // Online play: the browser talks to the Vite port only; socket traffic is forwarded to the game server.
    proxy: { '/socket.io': { target: process.env.SERVER_URL ?? 'http://localhost:3001', ws: true } },
  },
  test: { include: ['src/**/*.test.ts', 'server/**/*.test.ts'], environment: 'node' },
});
