// The small static server the development server and the browser tests
// share: GET only, files only from the folders it is given, the strict
// security headers on every reply. No dependencies.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep, resolve } from 'node:path';

export const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

// The policy a Firmamentum site can be served with: scripts, styles and
// pictures only from the site itself, nothing inline, no eval, no HTML
// strings anywhere (Trusted Types with no policy).
export const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'self'",
  "font-src 'self'", "base-uri 'none'", "form-action 'self'", "frame-ancestors 'none'",
  "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');

export const HEADERS = {
  'Content-Security-Policy': POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
};

/**
 * A server for Mounts: { '/prefix/': 'folder' }, the longest prefix first.
 * On_Post, if given, receives POSTs to /result (the browser tests' only).
 * @param {Record<string, string>} mounts
 * @param {{ policy?: string, on_post?: (body: string) => void, log?: boolean }} [options]
 */
export function make_server(mounts, options = {}) {
  const table = Object.entries(mounts)
    .map(([prefix, folder]) => [prefix, resolve(folder)])
    .sort((a, b) => b[0].length - a[0].length);
  const headers = { ...HEADERS, 'Content-Security-Policy': options.policy ?? POLICY };
  return createServer(async (req, res) => {
    if (options.log) console.error(`  ${req.method} ${req.url}`);
    if (req.method === 'POST' && req.url === '/result' && options.on_post) {
      let body = '';
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 1_000_000) break;
      }
      res.writeHead(204, headers).end();
      options.on_post(body);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, headers).end();
      return;
    }
    let path;
    try {
      path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    } catch {
      res.writeHead(400, headers).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    for (const [prefix, folder] of table) {
      if (!path.startsWith(prefix)) continue;
      const rest = normalize(path.slice(prefix.length));
      const file = join(folder, rest);
      const type = TYPES[extname(file).toLowerCase()];
      if (rest.split(/[\\/]/).includes('..') || !(file === folder || file.startsWith(folder + sep)) || !type
        || rest.split(/[\\/]/).some((part) => part.startsWith('.'))) {
        break;
      }
      try {
        const data = await readFile(file);
        res.writeHead(200, { ...headers, 'Content-Type': type });
        res.end(req.method === 'HEAD' ? undefined : data);
      } catch {
        res.writeHead(404, headers).end();
      }
      return;
    }
    res.writeHead(404, headers).end();
  });
}
