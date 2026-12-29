// Starts the game server and the Vite dev server together.
//   npm run dev:online   this computer only (several tabs / windows)
//   npm run dev:lan      also reachable from other devices on your Wi-Fi (phone)
import { spawn } from 'node:child_process';
import { networkInterfaces } from 'node:os';

const lan = process.argv.includes('--lan');
const serverPort = process.env.PORT ?? '3001';
const vitePort = process.env.VITE_PORT ?? '5173';

const children = [
  spawn('npx', ['tsx', 'watch', 'server/index.ts'], { stdio: 'inherit', env: { ...process.env, PORT: serverPort } }),
  spawn('npx', ['vite', '--port', vitePort, ...(lan ? ['--host'] : [])], {
    stdio: 'inherit',
    env: { ...process.env, SERVER_URL: `http://localhost:${serverPort}` },
  }),
];

setTimeout(() => {
  console.log('\n──────────────────────────────────────────────');
  console.log(`  This computer:  http://localhost:${vitePort}`);
  if (lan) {
    const addrs = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && a.family === 'IPv4' && !a.internal)
      .map((a) => a.address);
    for (const a of addrs) console.log(`  Your phone:     http://${a}:${vitePort}`);
    console.log('  Open the app on the computer with that same address too,');
    console.log('  so the invite link you copy works on the phone.');
  }
  console.log('──────────────────────────────────────────────\n');
}, 2500);

const stop = () => children.forEach((c) => c.kill('SIGTERM'));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
children.forEach((c) => c.on('exit', () => stop()));
