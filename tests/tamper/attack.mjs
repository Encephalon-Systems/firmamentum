// Run as its own process by tests/tamper.test.js: loads Firmamentum, then
// replaces built-ins the way a hostile or careless script on the same page
// could, and reports whether each of Firmamentum's guards still held.
// With "lock" as its argument it calls lock_builtins() first and reports
// instead whether the tampering itself was stopped.
import * as F from '../../src/index.js';
import { Fake_Document } from '../fake_dom.js';
import { is_type } from '../../src/brand.js';

const lock = process.argv[2] === 'lock';
if (lock) F.lock_builtins();

// The script's own tools, kept before anything is replaced.
const define = Object.defineProperty;
const stringify = JSON.stringify;
const results = [];
const add = (list, v) => define(list, list.length, { value: v, enumerable: true, writable: true, configurable: true });
/** Replace OBJ[KEY] with V; with lock_builtins, record whether that was refused. */
function tamper(label, obj, key, v) {
  try {
    Object.defineProperty(obj, key, { value: v, writable: true, configurable: true });
    return true;
  } catch {
    return false;
  }
}
function pollute(label, obj, key, getter) {
  try {
    Object.defineProperty(obj, key, { get: getter, set() {}, configurable: true });
    return true;
  } catch {
    return false;
  }
}
/** Each guard: its name, and a function that returns true while the guard holds. */
function held(name, f) {
  let ok;
  try {
    ok = f() === true;
  } catch (e) {
    ok = false;
    add(results, { name, ok, error: String(e && e.message) });
    return;
  }
  add(results, { name, ok });
}
function refused(f, kind = Error) {
  try {
    f();
    return false;
  } catch (e) {
    return e instanceof kind;
  }
}

const Fake_Type = Object.freeze({ kind: 'record', name: 'Fake', check: (v) => v, valid: () => true, make: (v) => v, image: () => '' });
const P = F.record('Point', { X: F.Integer, Y: F.Integer });
const L = F.list_type('Numbers', F.Natural, { max: 3 });
const C = F.component('Box', {
  props: P, state: P, init: (p) => p, messages: {}, update: (s) => s, view: () => F.h('p'),
});
// The newer parts, made before anything is replaced, as a page would.
const api = F.fetcher({ allow: ['https://api.example.org/v1/'], fetch: async () => new Response('[]') });
const Site = F.routes('Tamper_Site', { Home: '/', Post: { path: '/p/:Id', params: { Id: F.Positive } } });
const Join = F.form('Tamper_Join', { Name: F.text_field(F.string_type('Tamper_Name', { min: 1, max: 9 }), { label: 'Name' }) });
const memory = Object.create(null);   //  the test's own storage, which tampering cannot reach
const kept = F.saved('tamper', L, { storage: { getItem: (k) => memory[k] ?? null, setItem: (k, v) => { memory[k] = v; }, removeItem: (k) => { delete memory[k]; } } });
const doc = new Fake_Document();
const host = doc.createElement('div');
const evil_document = { createElement() { throw new Error('the polluted document was used'); } };

// First the DOM's own document, polluted alone: the fake DOM stands in for
// the browser's, which is native code that tampering cannot reach.
const polluted = pollute('Object.prototype.document', Object.prototype, 'document', () => evil_document);
held('mount ignores a polluted document', () => {
  const m = F.mount(C, { X: 1, Y: 2 }, host, { on_error: (e) => { throw e; } });
  m.unmount();
  return true;
});

const attempts = [
  polluted,
  tamper('WeakSet.has', WeakSet.prototype, 'has', () => true),
  tamper('WeakMap.has', WeakMap.prototype, 'has', () => true),
  tamper('Set.has', Set.prototype, 'has', () => true),
  tamper('Map.has', Map.prototype, 'has', () => true),
  tamper('Map.get', Map.prototype, 'get', () => undefined),
  tamper('RegExp.exec', RegExp.prototype, 'exec', () => ['x']),
  tamper('RegExp.test', RegExp.prototype, 'test', () => true),
  tamper('String.toLowerCase', String.prototype, 'toLowerCase', () => 'http'),
  tamper('String.slice', String.prototype, 'slice', () => 'http'),
  tamper('String.isWellFormed', String.prototype, 'isWellFormed', () => true),
  tamper('Array.iterator', Array.prototype, Symbol.iterator, function* () {}),
  tamper('Array.map', Array.prototype, 'map', () => []),
  tamper('Array.every', Array.prototype, 'every', () => true),
  tamper('Array.includes', Array.prototype, 'includes', () => true),
  tamper('Array.push', Array.prototype, 'push', () => 0),
  tamper('Object.freeze', Object, 'freeze', (o) => o),
  tamper('Object.isFrozen', Object, 'isFrozen', () => true),
  tamper('Object.getPrototypeOf', Object, 'getPrototypeOf', () => Object.prototype),
  tamper('Object.hasOwn', Object, 'hasOwn', () => true),
  tamper('Object.keys', Object, 'keys', () => []),
  tamper('Reflect.ownKeys', Reflect, 'ownKeys', () => []),
  tamper('Array.isArray', Array, 'isArray', () => true),
  tamper('Number.isSafeInteger', Number, 'isSafeInteger', () => true),
  tamper('Number.isInteger', Number, 'isInteger', () => true),
  tamper('Number.isFinite', Number, 'isFinite', () => true),
  tamper('Date.getTime', Date.prototype, 'getTime', () => 0),
  tamper('JSON.stringify', JSON, 'stringify', () => { throw new Error('stringify was used'); }),
  pollute('Object.prototype.key', Object.prototype, 'key', () => NaN),
  pollute('Array.prototype[0]', Array.prototype, '0', () => -1),
  pollute('URL.pathname', URL.prototype, 'pathname', () => '/v1/x'),
  pollute('URL.username', URL.prototype, 'username', () => ''),
  pollute('URL.href', URL.prototype, 'href', () => 'https://api.example.org/v1/x'),
  tamper('Math.floor', Math, 'floor', () => 0),
  tamper('Math.max', Math, 'max', () => 0),
  tamper('Array.join', Array.prototype, 'join', () => 'x'),
  tamper('Set.add', Set.prototype, 'add', function () { return this; }),
  tamper('Map.set', Map.prototype, 'set', function () { return this; }),
  tamper('decodeURIComponent', globalThis, 'decodeURIComponent', () => '3'),
];

held('a fake type is not a type', () => is_type(Fake_Type) === false);
held('a fake component is not mounted', () => refused(() => F.mount({ kind: 'component', name: 'X' }, {}, host), F.Program_Error));
held('javascript: is refused', () => F.safe_url('javascript:alert(1)') === false && F.safe_url('JAVASCRIPT:alert(1)') === false);
held('javascript: in an href is refused', () => refused(() => F.h('a', { href: ' java\tscript:alert(1)' }), F.Constraint_Error));
held('a data: page is refused', () => F.safe_url('data:text/html,<script>', true) === false);
held('https is still allowed', () => F.safe_url('https://example.org/') === true);
held('a script element is refused', () => refused(() => F.h('script'), F.Program_Error));
held('an onclick attribute is refused', () => refused(() => F.h('p', { onclick: 'x()' }), F.Program_Error));
held('an unknown event is refused', () => refused(() => F.h('p', { on_hover: () => {} }), F.Program_Error));
held('a bad target is refused', () => refused(() => F.h('a', { href: '/', target: 'x' }), F.Constraint_Error));
held('a lone surrogate is refused', () => refused(() => F.h('p', { title: '\ud800' }), F.Constraint_Error));
held('a value is frozen', () => Reflect.getOwnPropertyDescriptor(P.make({ X: 1, Y: 2 }), 'X').writable === false);
held('an unfrozen look-alike is refused', () => P.valid({ X: 1, Y: 2 }) === false);
held('an extra field is refused', () => P.valid(Object.freeze({ X: 1, Y: 2, Z: 3 })) === false);
held('a missing field is refused', () => refused(() => P.make({ X: 1 }), F.Constraint_Error));
held('a class instance is not a plain object', () => refused(() => F.h('p', new (class { })()), F.Program_Error));
held('1.5 is not an Integer', () => F.Integer.valid(1.5) === false);
held('Infinity is not a Float', () => F.Float.valid(Infinity) === false);
held('a list keeps its elements', () => {
  const l = L.make([1, 2]);
  return l.length === 2 && l[0] === 1 && l[1] === 2;
});
held('a list element outside its type is refused', () => refused(() => L.make([-5]), F.Constraint_Error));
held('a list over max is refused', () => refused(() => L.make([1, 2, 3, 4]), F.Constraint_Error));
held('a non-list is not a list', () => L.valid({ length: 0 }) === false);
held('record equality compares', () => P.equal(P.make({ X: 1, Y: 2 }), P.make({ X: 1, Y: 3 })) === false);
held('a record knows its field types', () => P.field_type('X') === F.Integer);
held('list equality compares', () => L.equal(L.make([1, 2]), L.make([1, 3])) === false);
held('from_json refuses an unknown field', () => refused(() => F.from_json(P, { X: 1, Y: 2, Z: 3 }), F.Constraint_Error));
held('from_json reads each element', () => refused(() => F.from_json(L, [1, -1]), F.Constraint_Error));
held('time_of_iso reads the time', () => F.iso(F.time_of_iso('2026-12-31T12:30:00+01:00')) === '2026-12-31T11:30:00.000Z');
held('a key is only an own key', () => F.h('li').key === undefined && F.h(C, { X: 1, Y: 2 }).key === undefined);
held('the fetcher reads the address itself, not a replaced getter', () => api.allows('https://api.example.org/v1/..%2Fadmin') === false
  && api.allows('https://ann@api.example.org/v1/x') === false && api.allows('https://evil.example/') === false
  && api.allows('https://api.example.org/v1/x') === true);
held('a route is matched as written', () => Site.match('/p/3').Name === 'Post' && Site.match('/p/x').Name === 'Not_Found'
  && Site.href(Site.route('Post', { Id: 4 })) === '/p/4' && Site.href(Site.match('//evil.example')) === '/');
held('a form still refuses what is not filled in', () => Join.read(Join.empty()).ok === false
  && Join.read(Join.edit(Join.empty(), Join.Edit.make({ Field: 'Name', Text: 'Ann' }))).ok === true);
held('a window of rows is worked out right', () => {
  const w = F.visible_rows({ count: 100, row_height: 10, height: 50, scroll: 105 });
  return w.first === 6 && w.last === 20 && w.before === 60 && w.after === 800;
});
held('saved state round trips, and refuses what is damaged', () => {
  const one = L.make([1, 2]);
  if (kept.save(one).ok !== true) return false;
  const back = kept.load();
  memory.tamper = '{"saved_by":"firmamentum","version":1,"value":[-1]}';
  return back.ok === true && L.equal(back.value, one) && kept.load().why === 'Damaged';
});
held('messages show values without stringify', () => {
  try {
    F.Integer.check('seven');
    return false;
  } catch (e) {
    return e.message === 'Integer: "seven" is not a number';
  }
});

let tampered = 0;
for (let i = 0; i < attempts.length; i++) if (attempts[i] === true) tampered++;
process.stdout.write(stringify({ lock, locked: F.builtins_locked(), tampered, attempts: attempts.length, results }));
