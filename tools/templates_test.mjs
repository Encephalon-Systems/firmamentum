// Each template driven in real browsers, as a visitor would use it:
//
//   node tools/templates_test.mjs [chromium|firefox|webkit ...]
//
// For each template it makes a fresh copy (its own empty data), adds the
// driver page (tests/templates_browser/drive.js), serves it under the
// templates' own server and strict policy, opens it, and prints what the
// driver reports.

import { mkdtemp, rm, cp, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { site_server } from '../templates/kit/serve.mjs';
import { launch, missing, BROWSER_NAMES } from './browser_test.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TEMPLATES = ['login', 'comments', 'forum', 'social', 'mail'];

/** Run TEMPLATE in BROWSER: the driver's report, or null if none came. @param {string} template @param {string} browser */
async function run(template, browser, page = 'drive.html', t = template) {
  const folder = await mkdtemp(join(tmpdir(), `firmamentum-${template}-`));
  await cp(join(ROOT, 'templates', template), folder, { recursive: true });
  const index = await readFile(join(folder, 'index.html'), 'utf8');
  await writeFile(join(folder, 'drive.html'), index.replace('</head>', '<script type="module" src="/drive.js"></script>\n</head>'));
  await cp(join(ROOT, 'tests', 'templates_browser', 'drive.js'), join(folder, 'drive.js'));
  if (template === 'comments') {
    const article = await readFile(join(folder, 'article.html'), 'utf8');
    await writeFile(join(folder, 'drive-article.html'), article.replace('</head>', '<script type="module" src="/drive.js"></script>\n</head>'));
  }
  let resolve_result;
  const result = new Promise((r) => { resolve_result = r; });
  // The site's own server, with one more address: /result, for the report.
  const outer = createServer();
  await new Promise((r) => outer.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${outer.address().port}`;
  /** @type {string[]} */
  const logged = [];
  const { server } = site_server(folder, { origin, log: (s) => logged.push(s) });
  const handle = server.listeners('request')[0];
  outer.on('request', async (req, res) => {
    if (req.method === 'POST' && req.url === '/result') {
      let body = '';
      for await (const chunk of req) body += chunk;
      res.writeHead(204).end();
      resolve_result(JSON.parse(body));
      return;
    }
    handle(req, res);
  });
  const open = await launch(browser, `${origin}/${page}?t=${t}#/`);
  const got = await Promise.race([result, new Promise((r) => setTimeout(() => r(null), Number(process.env.WAIT_MS ?? 90_000)))]);
  await open.stop();
  outer.close();
  await rm(folder, { recursive: true, force: true });
  return got && { ...got, logged };
}

let failed = 0;
const named = process.argv.slice(2);
for (const browser of named.length ? named : BROWSER_NAMES) {
  const absent = await missing(browser);
  if (absent.length) {
    console.log(`${browser}: not installed (${absent.join(', ')})`);
    if (named.length) failed++;
    continue;
  }
  for (const [template, page, t] of [...TEMPLATES.map((x) => [x, 'drive.html', x]), ['comments', 'drive-article.html', 'embed']]) {
    const got = await run(template, browser, page, t);
    if (!got) {
      console.log(`${browser} ${t}: no result`);
      failed++;
      continue;
    }
    console.log(`${browser} ${t}:`);
    for (const r of got.results) {
      console.log(`  ${r.ok ? 'ok  ' : 'FAIL'} ${r.name}${r.ok ? '' : `\n       ${r.message}`}`);
      if (!r.ok) failed++;
    }
    for (const l of got.logged) console.log(`  server: ${l.split('\n')[0]}`);
    if (got.logged.length) failed++;
  }
}
process.exitCode = failed ? 1 : 0;
