// Runs tests/browser in Chromium, Firefox and WebKit (Safari's engine)
// under a strict Content-Security-Policy with Trusted Types, and prints
// what each found. No dependencies: Node's own http server, and the
// browsers installed. Chromium and Firefox run headless; WebKitGTK's
// MiniBrowser has no headless mode, so it runs on a display of its own
// (Xvfb), never on the screen. A browser that is not installed is
// reported as missing, and counts as a failure only when named.
//
//   node tools/browser_test.mjs [chromium|firefox|webkit ...]

import { mkdtemp, rm, access } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { make_server, POLICY } from './server.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// The site's policy, tightened further: no styles at all, no form sent.
const TEST_POLICY = POLICY.replace("style-src 'self'", "style-src 'none'").replace("form-action 'self'", "form-action 'none'");

const BROWSERS = {
  chromium: (url, profile) => ['chromium', ['--headless=new', '--disable-gpu', '--no-first-run', ...(process.env.SHOW_BROWSER ? ['--enable-logging=stderr', '--v=0'] : []),
    '--no-default-browser-check', `--user-data-dir=${profile}`, url]],
  firefox: (url, profile) => ['firefox', ['--headless', '--no-remote', '--profile', profile, url]],
  webkit: (url) => [MINIBROWSER, ['--private', url], { display: true }],
};

const MINIBROWSER = process.env.MINIBROWSER
  ?? ['/usr/lib/webkit2gtk-4.1/MiniBrowser', '/usr/lib/webkitgtk-6.0/MiniBrowser', '/usr/libexec/webkit2gtk-4.1/MiniBrowser',
    '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser'].find((p) => { try { return statSync(p).isFile(); } catch { return false; } })
  ?? 'MiniBrowser';

/** Whether COMMAND can be found, as a path or on PATH. @param {string} command */
async function installed(command) {
  if (command.includes('/')) return access(command).then(() => true, () => false);
  for (const dir of (process.env.PATH ?? '').split(':')) {
    if (dir && await access(join(dir, command)).then(() => true, () => false)) return true;
  }
  return false;
}

/** An X display of its own, from Xvfb: [its name, the process]. */
async function own_display() {
  const xvfb = spawn('Xvfb', ['-displayfd', '1', '-screen', '0', '1280x1024x24', '-nolisten', 'tcp'], { stdio: ['ignore', 'pipe', 'ignore'] });
  const number = await new Promise((resolve, reject) => {
    let out = '';
    xvfb.stdout.on('data', (d) => {
      out += d;
      if (out.includes('\n')) resolve(out.trim());
    });
    xvfb.once('error', reject);
    xvfb.once('exit', () => reject(new Error('Xvfb stopped')));
  });
  return [`:${number}`, xvfb];
}

/**
 * Open URL in the browser NAME: { stop() } (stopping it, and its display).
 * @param {string} name @param {string} url
 */
export async function launch(name, url) {
  const profile = await mkdtemp(join(tmpdir(), `firmamentum-${name}-`));
  const [cmd, args, needs = {}] = BROWSERS[name](url, profile);
  let env = process.env;
  let display = null;
  if (needs.display) {
    const [name_of, xvfb] = await own_display();
    display = xvfb;
    env = { ...process.env, DISPLAY: name_of, GDK_BACKEND: 'x11', WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11',
      WEBKIT_DISABLE_COMPOSITING_MODE: '1', LIBGL_ALWAYS_SOFTWARE: '1' };
  }
  const child = spawn(cmd, args, { env, stdio: process.env.SHOW_BROWSER ? 'inherit' : 'ignore' });
  return {
    async stop() {
      child.kill('SIGTERM');
      await new Promise((r) => child.once('exit', r).once('error', r));
      if (display) {
        display.kill('SIGTERM');
        await new Promise((r) => display.once('exit', r));
      }
      await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

/** Whether the browser NAME, and what it needs, is installed: a list of what is missing. @param {string} name */
export async function missing(name) {
  const [cmd, , needs = {}] = BROWSERS[name]('', '');
  const absent = [];
  for (const c of [cmd, ...(needs.display ? ['Xvfb'] : [])]) if (!(await installed(c))) absent.push(c);
  return absent;
}

export const BROWSER_NAMES = Object.keys(BROWSERS);

async function run(name) {
  let resolve_result;
  const result = new Promise((r) => { resolve_result = r; });
  const server = make_server(
    { '/firmamentum/': join(ROOT, 'src'), '/tests/browser/': join(ROOT, 'tests', 'browser'), '/examples/': join(ROOT, 'examples') },
    { policy: TEST_POLICY, on_post: (body) => resolve_result(JSON.parse(body)), log: Boolean(process.env.SHOW_BROWSER) },
  );
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/tests/browser/index.html`;
  const profile = await mkdtemp(join(tmpdir(), `firmamentum-${name}-`));
  const [cmd, args, needs = {}] = BROWSERS[name](url, profile);
  let env = process.env;
  let display = null;
  if (needs.display) {
    const [name_of, xvfb] = await own_display();
    display = xvfb;
    // X only: never the Wayland session the user is looking at.
    env = { ...process.env, DISPLAY: name_of, GDK_BACKEND: 'x11', WAYLAND_DISPLAY: '', XDG_SESSION_TYPE: 'x11',
      WEBKIT_DISABLE_COMPOSITING_MODE: '1', LIBGL_ALWAYS_SOFTWARE: '1' };
  }
  const child = spawn(cmd, args, { env, stdio: process.env.SHOW_BROWSER ? 'inherit' : 'ignore' });
  const timeout = new Promise((r) => setTimeout(() => r(null), Number(process.env.WAIT_MS ?? 60_000)));
  const got = await Promise.race([result, timeout]);
  child.kill('SIGTERM');
  await new Promise((r) => child.once('exit', r).once('error', r));
  if (display) {
    display.kill('SIGTERM');
    await new Promise((r) => display.once('exit', r));
  }
  server.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  return got;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) await main();

async function main() {
let failed = 0;
const named = process.argv.slice(2);
for (const name of named.length ? named : Object.keys(BROWSERS)) {
  if (!BROWSERS[name]) {
    console.log(`${name}: no such browser (${Object.keys(BROWSERS).join(', ')})`);
    failed++;
    continue;
  }
  const [cmd, , needs = {}] = BROWSERS[name]('', '');
  const missing = [cmd, ...(needs.display ? ['Xvfb'] : [])];
  const absent = [];
  for (const c of missing) if (!(await installed(c))) absent.push(c);
  if (absent.length) {
    console.log(`${name}: not installed (${absent.join(', ')})`);
    if (named.length) failed++;
    continue;
  }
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
}
