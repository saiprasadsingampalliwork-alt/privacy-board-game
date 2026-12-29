import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { OnlineClient } from '../src/net/client';
import { createApp, type RunningServer } from './app';
import { defaultConfig } from './config';

let app: RunningServer;
let url: string;
beforeEach(async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ludo-static-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><title>ludo</title>');
  writeFileSync(join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
  writeFileSync(join(dir, '..', 'ludo-secret.txt'), 'secret');
  app = createApp(defaultConfig, undefined, { staticDir: dir });
  url = `http://localhost:${await app.listen(0)}`;
});
afterEach(() => app.close());

const get = (p: string, init?: RequestInit) => fetch(url + p, init);

describe('static serving', () => {
  it('serves the app, hashed assets with long cache, and the health check', async () => {
    const root = await get('/');
    expect(root.status).toBe(200);
    expect(root.headers.get('cache-control')).toBe('no-cache');
    expect(await root.text()).toContain('<title>ludo</title>');
    const js = await get('/assets/app-abc.js');
    expect(js.headers.get('content-type')).toContain('javascript');
    expect(js.headers.get('cache-control')).toContain('immutable');
    const h = await get('/healthz');
    expect(await h.text()).toBe('ok');
  });
  it('invite links fall back to index.html; missing files and assets are 404', async () => {
    const invite = await get('/?room=ABC234');
    expect(await invite.text()).toContain('ludo');
    expect((await get('/some/route')).status).toBe(200);
    expect((await get('/missing.js')).status).toBe(404);
    expect((await get('/assets/nope')).status).toBe(404);
  });
  it('refuses path traversal', async () => {
    for (const p of ['/..%2fludo-secret.txt', '/%2e%2e/ludo-secret.txt', '/..%5cludo-secret.txt']) {
      const r = await get(p);
      expect(await r.text()).not.toBe('secret');
    }
    // raw (unnormalised) request line, which fetch would tidy up
    const { request } = await import('node:http');
    const body = await new Promise<string>((res) => {
      const req = request({ host: 'localhost', port: Number(new URL(url).port), path: '/../ludo-secret.txt' }, (r) => {
        let s = '';
        r.on('data', (d) => (s += d));
        r.on('end', () => res(s));
      });
      req.end();
    });
    expect(body).not.toBe('secret');
  });
  it('only serves GET/HEAD and leaves Socket.IO working on the same origin', async () => {
    expect((await get('/', { method: 'POST' })).status).toBe(404);
    const c = new OnlineClient({}, url);
    const r = await c.create('Ann');
    expect(r.ok).toBe(true);
    c.close();
  });
});
