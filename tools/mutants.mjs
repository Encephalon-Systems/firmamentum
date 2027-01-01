// Fault planting (mutation testing), with no dependencies: each small
// fault this plants in src/ must make some test fail. One that leaves
// every test passing is a gap in the tests, unless it changes nothing
// (an equivalent mutant), which tools/mutants-equivalent.txt lists with
// the reason.
//
//   node tools/mutants.mjs [--jobs N] [--only file.js] [--limit N]
//
// It never touches the project: each worker plants faults in its own
// temporary copy. A run that hangs is stopped after a time limit and
// counts as caught (a fault that makes the program loop is found).

import { mkdtemp, rm, cp, readFile, writeFile, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { tmpdir, availableParallelism } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : fallback;
};
const JOBS = Number(opt('--jobs', Math.max(1, Math.floor(availableParallelism() / 2))));
const ONLY = opt('--only', null);
const LIMIT = Number(opt('--limit', Infinity));
const TIME_LIMIT_MS = 90_000;

// ------------------------------------------------------- where code is
//
// Which characters of a file are code, not comments, strings or regular
// expressions: faults are planted only in code. A light scanner, enough
// for Firmamentum's own sources.

function code_mask(text) {
  const mask = new Uint8Array(text.length);
  let i = 0;
  let last_significant = '';
  let last_word = '';
  const stack = [];   // template literal nesting: '`' while in its text, '{' inside ${ }
  while (i < text.length) {
    const c = text[i];
    const next = text[i + 1];
    const in_template_text = stack.length > 0 && stack[stack.length - 1] === '`';
    if (in_template_text) {
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { stack.pop(); i++; last_significant = '`'; continue; }
      if (c === '$' && next === '{') { stack.push('{'); i += 2; continue; }
      i++;
      continue;
    }
    if (c === '/' && next === '/') {
      while (i < text.length && text[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && next === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? text.length : end + 2;
      continue;
    }
    if (c === '"' || c === "'") {
      i++;
      while (i < text.length && text[i] !== c) i += text[i] === '\\' ? 2 : 1;
      i++;
      last_significant = c;
      continue;
    }
    if (c === '`') {
      stack.push('`');
      i++;
      continue;
    }
    if (c === '{' && stack.length > 0) stack.push('{');
    if (c === '}' && stack.length > 0 && stack[stack.length - 1] === '{') {
      stack.pop();
      i++;
      continue;   // back into the template's text
    }
    if (c === '/' && ('(,=:[!&|?{};'.includes(last_significant) || last_significant === '' || last_word === 'return')) {
      // A regular expression literal.
      i++;
      let in_class = false;
      while (i < text.length && text[i] !== '\n') {
        if (text[i] === '\\') { i += 2; continue; }
        if (text[i] === '[') in_class = true;
        else if (text[i] === ']') in_class = false;
        else if (text[i] === '/' && !in_class) break;
        i++;
      }
      i++;
      while (/[a-z]/.test(text[i] ?? '')) i++;
      last_significant = ')';
      continue;
    }
    mask[i] = 1;
    if (!/\s/.test(c)) {
      last_significant = c;
      if (/[A-Za-z_$]/.test(c)) {
        let j = i;
        while (j < text.length && /[A-Za-z0-9_$]/.test(text[j])) j++;
        last_word = text.slice(i, j);
        for (let k = i; k < j; k++) mask[k] = 1;
        last_significant = 'a';
        i = j;
        continue;
      }
      last_word = '';
    }
    i++;
  }
  return mask;
}

// ------------------------------------------------------------- the faults

const FAULTS = [
  { name: '=== to !==', find: /===/g, to: '!==' },
  { name: '!== to ===', find: /!==/g, to: '===' },
  { name: '<= to <', find: /<=/g, to: '<' },
  { name: '>= to >', find: />=/g, to: '>' },
  { name: '< to <=', find: /(?<![<=])<(?![<=])/g, to: '<=' },
  { name: '> to >=', find: /(?<![>=-])>(?![>=])/g, to: '>=' },
  { name: '&& to ||', find: /&&/g, to: '||' },
  { name: '|| to &&', find: /\|\|/g, to: '&&' },
  { name: 'drop !', find: /!(?=[A-Za-z_(])/g, to: '' },
  { name: 'true to false', find: /\btrue\b/g, to: 'false' },
  { name: 'false to true', find: /\bfalse\b/g, to: 'true' },
  { name: '+ 1 to - 1', find: /\+ 1\b/g, to: '- 1' },
  { name: '- 1 to + 1', find: /- 1\b/g, to: '+ 1' },
  { name: 'no throw', find: /\bthrow new\b/g, to: 'void new' },
  { name: 'return null to a reason', find: /\breturn null;/g, to: "return 'mutant';" },
  { name: 'no continue', find: /\bcontinue;/g, to: ';' },
  { name: 'no break', find: /\bbreak;/g, to: ';' },
];

function plant(file, text) {
  const mask = code_mask(text);
  const out = [];
  for (const f of FAULTS) {
    for (const m of text.matchAll(f.find)) {
      const at = m.index;
      let all_code = true;
      for (let k = at; k < at + m[0].length; k++) if (!mask[k]) all_code = false;
      if (!all_code) continue;
      const mutated = text.slice(0, at) + f.to + text.slice(at + m[0].length);
      const line_no = text.slice(0, at).split('\n').length;
      const line = text.split('\n')[line_no - 1];
      const new_line = mutated.split('\n')[line_no - 1];
      out.push({ file, line_no, fault: f.name, line: line.trim(), new_line: new_line.trim(), mutated });
    }
  }
  return out;
}

// ------------------------------------------------------------- running

// The tests of src/, by name (Node no longer takes a folder). The
// templates' server has tests of its own, slow ones, for its own code.
const TESTS = (await readdir(join(ROOT, 'tests')))
  .filter((f) => f.endsWith('.test.js') && f !== 'templates_server.test.js').map((f) => `tests/${f}`);

function run_tests(dir) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--test', '--test-timeout=60000', ...TESTS], {
      cwd: dir, stdio: 'ignore', env: { ...process.env, FUZZ_RUNS: '1500' }, detached: true,
    });
    const timer = setTimeout(() => {
      try { process.kill(-child.pid, 'SIGKILL'); } catch { /* gone */ }
    }, TIME_LIMIT_MS);
    child.on('exit', (code, signal) => {
      clearTimeout(timer);
      resolve(signal ? 'hung' : code === 0 ? 'passed' : 'failed');
    });
  });
}

async function make_copy() {
  const dir = await mkdtemp(join(tmpdir(), 'firmamentum-mutants-'));
  for (const part of ['src', 'tests', 'examples', 'package.json']) {
    await cp(join(ROOT, part), join(dir, part), { recursive: true, verbatimSymlinks: true });
  }
  return dir;
}

async function main() {
  const known = new Map();
  try {
    for (const raw of (await readFile(join(ROOT, 'tools', 'mutants-equivalent.txt'), 'utf8')).split('\n')) {
      const l = raw.trim();
      if (!l || l.startsWith('#')) continue;
      const [key, why] = l.split(' # ');
      known.set(key.trim(), why ?? '');
    }
  } catch { /* none yet */ }

  const files = (await readdir(join(ROOT, 'src'))).filter((f) => f.endsWith('.js') && (!ONLY || f === ONLY));
  let mutants = [];
  for (const f of files) mutants.push(...plant(f, await readFile(join(ROOT, 'src', f), 'utf8')));
  mutants = mutants.slice(0, LIMIT);
  console.log(`${mutants.length} faults in ${files.length} files, ${JOBS} at a time`);

  // A copy that passes untouched, or nothing below means anything.
  const check = await make_copy();
  const clean = await run_tests(check);
  await rm(check, { recursive: true, force: true });
  if (clean !== 'passed') {
    console.log(`the tests do not pass on the unchanged code (${clean}): stopping`);
    process.exitCode = 2;
    return;
  }

  const results = { failed: 0, hung: 0, passed: 0 };
  const survivors = [];
  let next = 0;
  let done = 0;
  async function worker() {
    const dir = await make_copy();
    try {
      for (;;) {
        const i = next++;
        if (i >= mutants.length) return;
        const m = mutants[i];
        const path = join(dir, 'src', m.file);
        const original = await readFile(path, 'utf8');
        await writeFile(path, m.mutated);
        const outcome = await run_tests(dir);
        await writeFile(path, original);
        results[outcome]++;
        if (outcome === 'passed') survivors.push(m);
        if (++done % 50 === 0) console.log(`  ${done} of ${mutants.length}`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }
  await Promise.all(Array.from({ length: JOBS }, worker));

  const key = (m) => `${m.file}: ${m.line} => ${m.new_line}`;
  const unexplained = survivors.filter((m) => !known.has(key(m)));
  console.log(`caught ${results.failed + results.hung} of ${mutants.length} (${results.hung} by a hang); `
    + `${survivors.length} survived, ${survivors.length - unexplained.length} of them known to change nothing`);
  for (const m of unexplained.sort((a, b) => a.file.localeCompare(b.file) || a.line_no - b.line_no)) {
    console.log(`\nSURVIVED ${m.file}:${m.line_no} (${m.fault})\n  ${m.line}\n  ${m.new_line}\n  key: ${key(m)}`);
  }
  process.exitCode = unexplained.length > 0 ? 1 : 0;
}

await main();
