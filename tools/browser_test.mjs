// Runs tests/browser in headless Chromium and Firefox under a strict
// Content-Security-Policy with Trusted Types, and prints what each found.
// No dependencies: Node's own http server, and the browsers installed.
//
//   node tools/browser_test.mjs [chromium|firefox ...]

import { mkdtemp, rm } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { make_server, POLICY } from './server.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// The site's policy, tightened further: no styles at all, no form sent.
const TEST_POLICY = POLICY.replace("style-src 'self'", "style-src 'none'").replace("form-action 'self'", "form-action 'none'");

const BROWSERS = {
  chromium: (url, profile) => ['chromium', ['--headless=new', '--disable-gpu', '--no-first-run', ...(process.env.SHOW_BROWSER ? ['--enable-logging=stderr', '--v=0'] : []),
    '--no-default-browser-check', `--user-data-dir=${profile}`, url]],
  firefox: (url, profile) => ['firefox', ['--headless', '--no-remote', '--profile', profile, url]],
};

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
