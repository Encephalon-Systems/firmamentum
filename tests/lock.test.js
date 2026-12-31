// lock_builtins, in this test file's own process (node --test runs each
// file in its own): after it, the built-ins cannot be changed, and
// Firmamentum works as before.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  lock_builtins, builtins_locked, record, list_type, Integer, Natural, h, component, mount,
  Constraint_Error, Program_Error, time_of_iso, iso,
} from '../src/index.js';
import { Fake_Document } from './fake_dom.js';

test('lock_builtins freezes the built-ins, once', () => {
  A.equal(builtins_locked(), false);
  // A host may lack one of the names it locks (a browser without
  // cross-origin isolation has no SharedArrayBuffer).
  delete globalThis.SharedArrayBuffer;
  lock_builtins();
  lock_builtins();   //  a second call changes nothing
  A.equal(builtins_locked(), true);
  A.throws(() => { Array.prototype.map = () => []; }, TypeError);
  A.throws(() => { WeakSet.prototype.has = () => true; }, TypeError);
  A.throws(() => Object.defineProperty(Object.prototype, 'polluted', { value: 1 }), TypeError);
  A.throws(() => { globalThis.Object = null; }, TypeError);
  A.throws(() => Object.defineProperty(globalThis, 'Array', { value: null }), TypeError, 'nor redefined');
  A.equal(({}).__proto__, Object.prototype, '__proto__ still works: an accessor is left as it is');
  A.equal(Object.getPrototypeOf(Object.create(null, {})), null);
  A.ok(Object.isFrozen(Object.getPrototypeOf(function* () {})), 'prototypes reached only from instances too');
});

test('ordinary code still sets its own name, message and toString', () => {
  const e = new Error('x');
  e.name = 'Mine';
  e.message = 'changed';
  A.equal(e.name, 'Mine');
  A.equal(String(e), 'Mine: changed');
  const o = {};
  o.toString = () => 'mine';
  A.equal(`${o}`, 'mine');
  A.equal(Object.keys(o).join(), 'toString', 'an own, ordinary property');
  A.equal(new TypeError('t').name, 'TypeError', 'the inherited value reads as before');
  A.throws(() => { Error.prototype.name = 'X'; }, TypeError, 'but not on the built-in itself');
  A.throws(() => { Object.prototype.toString = () => 'evil'; }, TypeError);
  A.equal(Object.prototype.toString.call([]), '[object Array]');
  A.throws(() => { Object.freeze({}).toString = () => 'x'; }, TypeError, 'a frozen object of its own stays frozen');
  e.name = 'Again';
  A.equal(e.name, 'Again', 'set twice: an ordinary, writable property');
  A.ok(delete e.name, 'and configurable');
  A.equal(e.name, 'Error');
  const listed = [];
  for (const k in o) listed.push(k);
  A.deepEqual(listed, ['toString'], 'enumerable, as an assignment makes it');
});

test('Firmamentum works with the built-ins locked', () => {
  A.ok(builtins_locked());
  const P = record('Locked_Point', { X: Integer, Y: Integer });
  A.equal(P.make({ X: 1, Y: 2 }).Y, 2);
  A.throws(() => P.make({ X: 1 }), Constraint_Error);
  const e = (() => { try { P.make({ X: 1 }); } catch (x) { return x; } })();
  A.equal(e.name, 'Constraint_Error');
  const L = list_type('Locked_List', Natural);
  A.equal(L.equal(L.make([1, 2]), L.make([1, 3])), false);
  A.equal(iso(time_of_iso('2026-12-31T12:00:00.25Z')), '2026-12-31T12:00:00.250Z');
  A.throws(() => h('script'), Program_Error);
  const doc = new Fake_Document();
  const host = doc.createElement('div');
  const S = record('Locked_State', { N: Natural });
  const C = component('Locked_Counter', {
    props: record('Locked_Props', {}), state: S, init: () => S.make({ N: 0 }),
    messages: { Up: null }, update: (s) => S.with(s, { N: s.N + 1 }),
    view: (_p, s) => h('p', null, `${s.N}`),
  });
  const m = mount(C, {}, host, { document: doc });
  m.send('Up');
  A.equal(host.html, '<div><p>1</p></div>');
  m.unmount();
});
