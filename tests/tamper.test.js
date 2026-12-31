// Tampered built-ins: tests/tamper/attack.mjs replaces 30 of the built-ins
// Firmamentum's checks rely on (WeakSet.prototype.has, RegExp.prototype.exec,
// the array iterator, Object.freeze, a setter on Array.prototype[0], ...)
// after Firmamentum has loaded, and reports whether each guard still held.
// It runs as its own process so the test runner's built-ins stay whole.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./tamper/attack.mjs', import.meta.url));
const run = (/** @type {string[]} */ args) => JSON.parse(execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' }));

function all_held(/** @type {any} */ report) {
  const broken = report.results.filter((/** @type {any} */ r) => !r.ok);
  A.deepEqual(broken, [], 'every guard holds');
  A.ok(report.results.length >= 30);
}

test('built-ins replaced after loading change none of the checks', () => {
  const report = run([]);
  A.equal(report.locked, false);
  A.equal(report.tampered, report.attempts, 'every replacement took effect: the test really tampered');
  all_held(report);
});

test('lock_builtins stops the replacing itself, and Firmamentum works locked', () => {
  const report = run(['lock']);
  A.equal(report.locked, true);
  A.equal(report.tampered, 0, 'no replacement took effect');
  all_held(report);
});
