// The helpers in src/primordials.js, at their edges.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { ascii_lower, code_points, set_own, push_own, copy_part, own } from '../src/primordials.js';
import { Constraint_Error } from '../src/index.js';

test('ascii_lower changes A to Z and nothing else', () => {
  A.equal(ascii_lower('@AZ[`az{'), '@az[`az{');
  A.equal(ascii_lower('\u0130\u00c9'), '\u0130\u00c9', 'not other letters');
  A.equal(ascii_lower(''), '');
});

test('code_points counts characters, a surrogate pair as one', () => {
  A.equal(code_points(''), 0);
  A.equal(code_points('abc'), 3);
  A.equal(code_points('\ud800\udc00'), 1, 'U+10000: low surrogate DC00');
  A.equal(code_points('\udbff\udfff'), 1, 'U+10FFFF: low surrogate DFFF');
  A.equal(code_points('\ud7ff\ue000'), 2, 'the code points either side of the surrogates');
});

test('set_own, push_own and copy_part make ordinary properties', () => {
  const o = {};
  set_own(o, 'a', 1);
  o.a = 2;
  A.equal(o.a, 2, 'writable');
  A.ok(delete o.a, 'configurable');
  A.deepEqual(Object.keys(o), []);
  set_own(o, 'b', 1);
  A.deepEqual(Object.keys(o), ['b'], 'enumerable');
  const l = [];
  push_own(l, 'x');
  push_own(l, 'y');
  A.deepEqual(l, ['x', 'y']);
  A.deepEqual(copy_part(['a', 'b', 'c', 'd'], 1, 3), ['b', 'c']);
  A.equal(own({ k: 1 }, 'k'), 1);
  A.equal(own(Object.create({ k: 1 }), 'k'), undefined, 'never an inherited one');
  A.equal(own(null, 'k'), undefined);
});

test('the errors\' names are their own, fixed, and not listed', () => {
  const e = new Constraint_Error('x');
  A.equal(e.name, 'Constraint_Error');
  const listed = [];
  for (const k in e) listed.push(k);
  A.deepEqual(listed, []);
  A.throws(() => { Constraint_Error.prototype.name = 'Other'; }, TypeError);
});
