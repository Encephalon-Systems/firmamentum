// Runs tests/browser in headless Chromium and Firefox under a strict
// Content-Security-Policy with Trusted Types, and prints what each found.
// No dependencies: Node's own http server, and the browsers installed.
//
//   node tools/browser_test.mjs [chromium|firefox ...]

import { createServer } from 'node:http';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, normalize, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SERVED = ['src', join('tests', 'browser')];

const POLICY = [
  "default-src 'none'", "script-src 'self'", "connect-src 'self'", "img-src 'self' data:",
  "style-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');

const TYPES = { '.js': 'text/javascript', '.html': 'text/html; charset=utf-8' };

const BROWSERS = {
  chromium: (url, profile) => ['chromium', ['--headless=new', '--disable-gpu', '--no-first-run', ...(process.env.SHOW_BROWSER ? ['--enable-logging=stderr', '--v=0'] : []),
    '--no-default-browser-check', `--user-data-dir=${profile}`, url]],
  firefox: (url, profile) => ['firefox', ['--headless', '--no-remote', '--profile', profile, url]],
};

async function run(name) {
  let resolve_result;
  const result = new Promise((r) => { resolve_result = r; });
  const server = createServer(async (req, res) => {
    const headers = {
      'Content-Security-Policy': POLICY, 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Opener-Policy': 'same-origin', 'Referrer-Policy': 'no-referrer', 'Cache-Control': 'no-store',
    };
    if (process.env.SHOW_BROWSER) console.error(`  ${req.method} ${req.url}`);
    if (req.method === 'POST' && req.url === '/result') {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.writeHead(204, headers).end();
      resolve_result(JSON.parse(body));
      return;
    }
    const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^[/\\]+/, '');
    const inside = SERVED.some((d) => path.startsWith(d + sep)) && !path.split(sep).includes('..');
    if (req.method !== 'GET' || !inside || !TYPES[extname(path)]) {
      res.writeHead(404, headers).end();
      return;
    }
    try {
      const data = await readFile(join(ROOT, path));
      res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(path)] }).end(data);
    } catch {
      res.writeHead(404, headers).end();
    }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/tests/browser/index.html`;
  const profile = await mkdtemp(join(tmpdir(), `firmamentum-${name}-`));
  const [cmd, args] = BROWSERS[name](url, profile);
  const child = spawn(cmd, args, { stdio: process.env.SHOW_BROWSER ? 'inherit' : 'ignore' });
  const timeout = new Promise((r) => setTimeout(() => r(null), Number(process.env.WAIT_MS ?? 60_000)));
  const got = await Promise.race([result, timeout]);
  child.kill('SIGTERM');
  await new Promise((r) => child.once('exit', r).once('error', r));
  server.close();
  await rm(profile, { recursive: true, force: true });
  return got;
}

let failed = 0;
for (const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(BROWSERS)) {
  const got = await run(name);
  if (!got) {
    console.log(`${name}: no result within a minute`);
    failed++;
    continue;
  }
  console.log(`${name}: ${got.agent}`);
  for (const r of got.results) {
    console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : '\n       ' + r.message.split('\n')[0]}`);
    if (!r.ok) failed++;
  }
  if (got.violations.length) console.log(`  policy reports: ${got.violations.join('; ')}`);
}
process.exitCode = failed ? 1 : 0;
