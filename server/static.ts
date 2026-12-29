import { createReadStream, statSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json',
  '.map': 'application/json',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};

/** Serves the built client from `root`. Unknown paths get index.html so invite links work. Returns false if nothing was served. */
export function createStaticHandler(root: string) {
  const base = resolve(root);
  const fileAt = (p: string) => {
    try {
      const s = statSync(p);
      return s.isFile() ? s : null;
    } catch {
      return null;
    }
  };

  return (req: IncomingMessage, res: ServerResponse): boolean => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return false;
    let pathname: string;
    try {
      pathname = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400).end();
      return true;
    }
    if (pathname.includes('\0')) {
      res.writeHead(400).end();
      return true;
    }
    let target = resolve(join(base, normalize(pathname)));
    if (target !== base && !target.startsWith(base + sep)) {
      res.writeHead(403).end(); // path traversal
      return true;
    }
    let stat = fileAt(target);
    const isAsset = pathname.startsWith('/assets/');
    if (!stat) {
      // A missing file with an extension is a real 404; anything else is a client-side route.
      if (extname(pathname) || isAsset) {
        res.writeHead(404, SECURITY).end('Not found');
        return true;
      }
      target = join(base, 'index.html');
      stat = fileAt(target);
      if (!stat) {
        res.writeHead(503, SECURITY).end('Client not built. Run npm run build.');
        return true;
      }
    }
    const isHtml = extname(target) === '.html';
    res.writeHead(200, {
      ...SECURITY,
      'content-type': TYPES[extname(target)] ?? 'application/octet-stream',
      'content-length': stat.size,
      // Hashed files never change; the HTML must always be re-checked so deploys take effect.
      'cache-control': isHtml ? 'no-cache' : isAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(target).pipe(res);
    return true;
  };
}
