// Faults once found in Firmamentum, each with the rule it broke.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Integer, Natural, Float, Boolean, Constraint_Error, Program_Error, range, real, modular, enumeration, string_type, subtype,
  record, list_type, array_type, from_json, to_json, saved, form, number_field, routes, fetcher, component, mount, h,
} from '../src/index.js';
import { cut_short } from '../src/primordials.js';
import { Fake_Document } from './fake_dom.js';
import * as F from '../src/index.js';
import { render } from '../src/testing.js';

const zero = (v, why) => A.ok(Object.is(v, 0), why);

test('-0 never gets into a value', () => {
  for (const T of [Integer, Float, range('R', -0, 5), real('S', -5, -0), modular('M', 8)]) {
    A.equal(T.valid(-0), false, T.name);
    A.throws(() => T.check(-0), /-0 is not a value: use 0/);
  }
  zero(range('R', -0, 5).first);
  zero(range('R', -5, -0).last);
  zero(real('S', -0, 5).first);
  zero(real('S', -5, -0).last);
  zero(Integer.div(-1, 2), 'div');
  A.equal(Integer.div(-7, 2), -3);
  zero(Float.mul(-1, 0), 'mul');
  zero(Float.div(0, -3), 'real div');
  zero(from_json(Integer, JSON.parse('-0')), 'what JSON calls -0 is 0');
  zero(from_json(Float, JSON.parse('-0.0')));
  const F = form('F', { N: number_field(Integer, { label: 'N' }) });
  zero(F.read(F.edit(F.empty(), F.Edit.make({ Field: 'N', Text: '-0' }))).value.N, 'typed');
  const P = record('P', { X: Integer });
  A.ok(P.equal(P.make({ X: Integer.div(-1, 2) }), P.make({ X: 0 })));
  const kept = new Map();
  const storage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
  A.equal(saved('k', P, { storage }).save(P.make({ X: Integer.div(-1, 2) })).ok, true);
});

test('a pattern matches the whole string, whatever its flags', () => {
  const W = string_type('W', { pattern: /[a-z]+/m });
  A.ok(W.valid('ok'));
  for (const s of ['ok\n<script>', '<script>\nok', 'ok\n', '\nok']) A.equal(W.valid(s), false, JSON.stringify(s));
  const Lines = string_type('Lines', { pattern: /(^[a-z]+$\n?)+/m });
  A.ok(Lines.valid('one\ntwo'), 'its own ^ and $ still mean lines');
  A.equal(Lines.valid('one\n2'), false);
});

test('a shift past every bit is 0, and costs nothing', () => {
  const Word = modular('Word', 2 ** 32);
  A.equal(Word.shift_left(1, 31), 2 ** 31);
  A.equal(Word.shift_left(3, 32), 0);
  A.equal(Word.shift_left(1, Natural.last), 0);
  A.throws(() => Word.shift_left(-1, 99), Constraint_Error);
  A.throws(() => Word.shift_left(1, -1), Constraint_Error);
  A.throws(() => modular('M10', 10).shift_left(1, 99), Program_Error);
});

test('a subtype\'s operations make only its own values', () => {
  const Pair = record('Pair', { A: Integer, B: Integer });
  const Ordered = subtype('Ordered', Pair, (p) => p.A <= p.B, 'A <= B');
  const good = Ordered.make({ A: 1, B: 2 });
  A.throws(() => Ordered.make({ A: 9, B: 1 }), /Ordered: an object does not satisfy A <= B/);
  A.throws(() => Ordered.with(good, { A: 3 }), Constraint_Error);
  A.throws(() => from_json(Ordered, { A: 9, B: 1 }), Constraint_Error);
  A.equal(from_json(Ordered, { A: 1, B: 9 }).B, 9);
  const C = component('C', { props: Ordered, state: record('S', {}), init: () => Object.freeze({}), messages: {}, update: (s) => s, view: () => h('p') });
  A.throws(() => h(C, { A: 9, B: 1 }), Constraint_Error);

  const Some = subtype('Some', list_type('L', Integer), (l) => l.length > 0 && l[0] === 1);
  const one = Some.make([1]);
  A.deepEqual(Some.append(one, 2), [1, 2]);
  for (const f of [() => from_json(Some, []), () => Some.make([2]), () => Some.remove_at(one, 0), () => Some.replace_at(one, 0, 2)]) A.throws(f, Constraint_Error);
  const Row = subtype('Row', array_type('Three', range('I', 1, 3), Integer), (r) => r.get(1) > 0);
  A.equal(Row.filled(2).get(3), 2);
  A.throws(() => Row.filled(0), Constraint_Error);

  const Even = subtype('Even', range('Small', 0, 9), (v) => v % 2 === 0);
  A.deepEqual([Even.in(3), Even.in(4), Even.in('4')], [false, true, false]);
  A.equal(Even.value(' 4 '), 4);
  A.throws(() => Even.value('3'), Constraint_Error);
  A.deepEqual([...Even.values()], [0, 2, 4, 6, 8]);
  A.equal(Even.add(4, 1), 5, 'arithmetic is the base type\'s, as in Ada');
  const Low = Even.subtype('Low', 0, 5);
  A.deepEqual([...Low.values()], [0, 2, 4]);
  A.throws(() => Low.check(3), /Low: 3 does not satisfy/);
  const Warm = subtype('Warm', enumeration('Colour', ['Red', 'Blue']), (c) => c === 'Red');
  A.deepEqual([...Warm.values()], ['Red']);
  A.throws(() => Warm.value('blue'), Constraint_Error);
});

const Any = string_type('Any');

test('routes: no address leads to another site, or to another route', () => {
  const S = routes('S', { Home: '/', User: { path: '/:Who/:Tab', params: { Who: Any, Tab: Any } }, At: { path: '/at/x/:X', params: { X: Float } } });
  for (const p of ['//evil.example', '/\t/evil.example', '/\n\\evil.example', '/a/b/c\r', '/\\evil.example']) {
    const to = new URL(S.href(S.match(p)), 'https://me.example/');
    A.equal(to.origin, 'https://me.example', JSON.stringify(p));
  }
  for (const Who of ['', '.', '..']) {
    A.throws(() => S.href('User', { Who, Tab: 'x' }), /S: User\.Who: ".*" cannot be part of an address/);
    A.equal(S.match(`/${Who}/x`).Name, 'Not_Found');
    A.equal(S.Route.valid(Object.freeze({ Name: 'User', Params: Object.freeze({ Who, Tab: 'x' }) })), false);
  }
  A.equal(S.match('/.../x').Name, 'User');
  for (const X of [1e-7, 1e21, -2.5e-9, 1.5, 0]) A.equal(S.match(S.href('At', { X })).Params.X, X);
  for (const t of ['1e', 'e5', '-0', '1e999']) A.equal(S.match(`/at/x/${t}`).Name, 'Not_Found', t);
});

test('routes: an address no type would take is Not_Found, not an error', () => {
  const S = routes('S', { Home: '/' });
  A.equal(S.match('/\ud800').Params.Path, '/\ufffd');
  A.equal(S.match(`/${'😀'.repeat(1100)}`).Params.Path, `/${'😀'.repeat(1023)}`);
});

test('cut_short: whole characters, at most so many units', () => {
  A.equal(cut_short('abc', 2), 'ab');
  A.equal(cut_short('abc', 9), 'abc');
  A.equal(cut_short('a😀b', 2), 'a');
  A.equal(cut_short('a😀b', 3), 'a😀');
  A.equal(cut_short('\udc00a\ud800b\ud800', 9), '\ufffda\ufffdb\ufffd');
  A.equal(cut_short('\ud800\ud800\udfff\udbff\udc00', 9), '\ufffd\ud800\udfff\udbff\udc00');
  A.equal(cut_short('\ud7ff\ue000', 9), '\ud7ff\ue000');
  A.equal(cut_short('\ud800\ue000', 9), '\ufffd\ue000');
  A.equal(cut_short('\udfff', 9), '\ufffd');
});

const reply = (body, init = {}) => fetcher({ allow: ['https://a.example/'], fetch: async () => new Response(body, { headers: { 'content-type': 'application/json' }, ...init }) });

test('fetching: a request never rejects, whatever the reply says', async () => {
  const P = record('P', { X: Integer });
  for (const key of ['\\ud800', '😀'.repeat(400), `a${'😀'.repeat(400)}`]) {
    const r = await reply(`{"${key}":1}`).get('https://a.example/x', P);
    A.equal(r.error.Kind, 'Wrong_Shape');
  }
  for (let i = 0; i < 4; i++) A.equal((await reply('x'.repeat(i) + '😀'.repeat(60)).get('https://a.example/x', P)).error.Kind, 'Not_Json');
});

test('fetching: with no reply type, a success is a success whatever it holds', async () => {
  const P = record('P', { X: Integer });
  const send = (f) => f.send('POST', 'https://a.example/x', P, P.make({ X: 1 }), null);
  A.deepEqual(await send(reply('ok', { headers: { 'content-type': 'text/plain' } })), { ok: true, value: null });
  A.deepEqual(await send(reply(null, { status: 201, headers: {} })), { ok: true, value: null });
  A.equal((await send(reply('no', { status: 500 }))).error.Kind, 'Status');
  let told = 0;
  const odd = (body) => fetcher({ allow: ['https://a.example/'], fetch: async () => ({ status: 200, body }) });
  A.equal((await send(odd({ cancel: () => { told++; return Promise.reject(new Error('no')); } }))).ok, true);
  A.equal((await send(odd({ cancel: () => { told++; } }))).ok, true);
  A.equal((await send(odd({}))).ok, true);
  A.equal(told, 2);
});

const On = record('On', { On: Boolean });
const Empty = record('Empty', {});
const Count = record('Count', { N: Natural });

/** A page whose elements, as a browser's do, tell of a blur as they are taken away while focused. */
function page() {
  const doc = new Fake_Document();
  const host = doc.createElement('div');
  const made = doc.createElement.bind(doc);
  doc.createElement = (tag) => {
    const e = made(tag);
    const remove = e.removeChild.bind(e);
    e.removeChild = (n) => blurring(n, remove);
    return e;
  };
  const blurring = (n, remove) => {
    for (const x of [n, ...(n.elements?.() ?? [])]) if (x.focused) { x.focused = false; x.fire('blur'); }
    return remove(n);
  };
  const remove = host.removeChild.bind(host);
  host.removeChild = (n) => blurring(n, remove);
  const live = new Set();
  const timers = { set_interval: () => { const id = {}; live.add(id); return id; }, clear_interval: (id) => live.delete(id), now: () => 0 };
  const errors = [];
  return { host, live, errors, options: { timers, on_error: (e) => errors.push(e.message) } };
}

test('a field blurred as new props take it away: its message waits for the change', () => {
  let updates = 0;
  const C = component('C', {
    props: On, state: Count, init: () => Count.make({ N: 0 }), messages: { Blurred: null }, update: (s) => { updates++; return Count.make({ N: s.N + 1 }); },
    view: (p, s, send) => h('div', null, p.On ? h('input', { 'aria-label': 'x', on_blur: () => send('Blurred') }) : h('b', null, 'gone'), h('p', null, `${s.N}`)),
  });
  const g = page();
  const app = mount(C, { On: true }, g.host, g.options);
  g.host.elements().find((e) => e.tagName === 'input').focused = true;
  app.set_props({ On: false });
  A.equal(g.host.textContent, 'gone1');
  app.set_props({ On: true });
  g.host.elements().find((e) => e.tagName === 'input').focused = true;
  app.unmount();
  app.unmount();
  A.equal(g.host.firstChild, null);
  A.deepEqual([app.state().N, updates], [1, 1], 'a page that has gone hears no more');
  A.deepEqual(g.errors, []);
});

const Ticking = component('Ticking', { props: Empty, state: Empty, init: () => Empty.make({}), messages: { Tick: null }, every: { Tick: 1000 }, update: (s) => s, view: () => h('i', null, 't') });

test('unmounted by its own update, view or blur, a page stays gone and no timer runs on', () => {
  for (const when of ['update', 'blur', 'props view', 'props blur']) {
    let app;
    const C = component('C', {
      props: On, state: On, init: () => On.make({ On: false }), messages: { Go: null },
      update: () => { if (when === 'update') app.unmount(); return On.make({ On: true }); },
      view: (p, s) => {
        if (when === 'props view' && p.On) app.unmount();
        return h('div', null, p.On || s.On ? h(Ticking, {}) : h('input', { 'aria-label': 'x', on_blur: () => app.unmount() }));
      },
    });
    const g = page();
    app = mount(C, { On: false }, g.host, g.options);
    if (when.endsWith('blur')) g.host.elements().find((e) => e.tagName === 'input').focused = true;
    if (when.startsWith('props')) app.set_props({ On: true });
    else app.send('Go');
    A.equal(g.live.size, 0, when);
    A.equal(g.host.firstChild, null, when);
    A.throws(() => app.set_props({ On: false }), /unmounted/);
    A.deepEqual(g.errors, [], when);
  }
});

test('a new root after an unmount in the same change goes nowhere', () => {
  let app;
  const C = component('C', { props: On, state: Empty, init: () => Empty.make({}), messages: {}, update: (s) => s,
    view: (p) => (p.On ? h('p', null, 'new') : h('div', null, h(Going, {}))) });
  const Going = component('Going', { props: Empty, state: Empty, init: () => Empty.make({}), messages: {}, update: (s) => s, view: () => h('i') });
  const g = page();
  // The document makes the new root while the old is still there: a page
  // may unmount even then.
  app = mount(C, { On: false }, g.host, g.options);
  const doc = g.host.ownerDocument;
  const create = doc.createElement;
  doc.createElement = (tag) => { app.unmount(); return create(tag); };
  app.set_props({ On: true });
  A.equal(g.host.firstChild, null);
});

test('an aria attribute\'s true is the word', () => {
  A.equal(h('button', { 'aria-expanded': true }, 'x').attrs['aria-expanded'], 'true');
  A.equal(h('button', { 'aria-expanded': false }, 'x').attrs['aria-expanded'], false);
  A.equal(h('button', { disabled: true }, 'x').attrs.disabled, true);
});

test('to_json writes the value, whatever toJSON is planted on a prototype', () => {
  const L = list_type('L', Integer);
  const Three = array_type('Three', range('I', 1, 3), Integer);
  const S = routes('S', { Home: '/', Post: { path: '/posts/:Id', params: { Id: Natural } } });
  const All = record('All', { L, Three, Where: S.Route, Word: Any, Yes: Boolean });
  const v = All.make({ L: L.make([1, 2]), Three: Three.make([1, 2, 3]), Where: S.route('Post', { Id: 7 }), Word: 'w', Yes: true });
  const text = '{"L":[1,2],"Three":[1,2,3],"Where":{"Name":"Post","Params":{"Id":7}},"Word":"w","Yes":true}';
  const evil = { value: () => ['evil'], configurable: true, writable: true };
  const where = [Object, Array, String, Number, globalThis.Boolean].map((C) => C.prototype);
  A.equal(to_json(All, v), text);
  for (const p of where) Object.defineProperty(p, 'toJSON', evil);
  let got;
  try {
    got = [to_json(All, v), to_json(L, v.L), to_json(Three, v.Three), to_json(S.Route, v.Where)];
  } finally {
    for (const p of where) delete p.toJSON;
  }
  A.deepEqual(got, [text, '[1,2]', '[1,2,3]', '{"Name":"Post","Params":{"Id":7}}']);
  A.ok(All.equal(from_json(All, JSON.parse(text)), v));
});

// ------------------------------------------------ the third hunt

const Flag = F.record('Found_Flag', { On: F.Boolean });
const Blank = F.record('Found_Empty', {});
const still = { state: Blank, init: () => Blank.make({}), messages: {}, update: (s) => s };

test('ui: a child that becomes another element leaves nothing of the old one', () => {
  const Child = F.component('Swap_Child', { ...still, props: Flag, view: (p) => (p.On ? F.h('ul', null, F.h('li', null, 'item')) : F.h('p', null, 'Loading')) });
  const Wrap = F.component('Swap_Wrap', { ...still, props: Flag, view: (p) => F.h(Child, p) });
  const Page = F.component('Swap_Page', { ...still, props: Flag, view: (p) => F.h('main', null, F.h('b', null, 'x'), F.h(Child, p), F.h(Wrap, p), F.h('i', null, 'y')) });
  const page = render(Page, { On: false });
  page.set_props({ On: true });
  const list = '<ul><li>item</li></ul>';
  A.equal(page.html(), `<div><main><b>x</b>${list}${list}<i>y</i></main></div>`);
  page.set_props({ On: false });
  A.equal(page.html(), '<div><main><b>x</b><p>Loading</p><p>Loading</p><i>y</i></main></div>');
  A.deepEqual(page.errors, []);
});

test('ui: what is mounted where something was takes its place, timers and all', () => {
  const S = F.record('Ticks_State', { N: F.Natural });
  const Ticks = F.component('Ticks', { props: Blank, state: S, init: () => S.make({ N: 0 }), messages: { Tick: F.Time }, update: (s) => S.make({ N: s.N + 1 }), every: { Tick: F.seconds(1) }, view: (_p, s) => F.h('p', null, String(s.N)) });
  const document = new Fake_Document();
  const host = document.createElement('div');
  let running = 0;
  const timers = { set_interval: () => ++running, clear_interval: () => running--, now: () => 0 };
  const first = F.mount(Ticks, {}, host, { document, timers });
  const second = F.mount(Ticks, {}, host, { document, timers });
  A.equal(running, 1);
  A.throws(() => first.send('Tick', F.time_of(0)), /not on the page/);
  first.unmount();                     //  again does nothing, and takes nothing of the second's
  A.equal(host.html, '<div><p>0</p></div>');
  second.unmount();
  A.equal(running, 0);
});

test('ui: a property the view no longer gives goes back to none', () => {
  const Page = F.component('Left_Out', {
    ...still, props: Flag,
    view: (p) => F.h('form', null,
      F.h('input', { type: 'checkbox', 'aria-label': 'a', ...(p.On ? { checked: true } : {}) }),
      F.h('input', { type: 'text', 'aria-label': 'b', ...(p.On ? { value: 'typed' } : {}) }),
      F.h('textarea', { 'aria-label': 'c', ...(p.On ? { value: 'more' } : {}) }),
      F.h('select', { 'aria-label': 'd' }, F.h('option', { ...(p.On ? { selected: true, value: 'v' } : {}) }, 'one'))),
  });
  const page = render(Page, { On: true });
  A.equal(page.find('input').checked, true);
  page.set_props({ On: false });
  A.equal(page.find('input').checked, false);
  A.equal(page.find('input', 1).value, '');
  A.equal(page.find('input', 1).hasAttribute('value'), false);
  A.equal(page.find('textarea').value, '');
  A.equal(page.find('option').selected, false);
  A.equal(page.find('option').value, 'v', 'an option without one is its text: the browser says');
  page.find('input', 1).value = 'typed by hand';
  page.set_props({ On: false });
  A.equal(page.find('input', 1).value, 'typed by hand', 'one the view never gave is the visitor\'s');
});

test('ui: a file field takes no value, said before the page changes', () => {
  A.throws(() => F.h('input', { type: 'FILE', 'aria-label': 'f', value: 'x' }), /only the visitor can choose its file/);
  F.h('input', { type: 'file', 'aria-label': 'f', value: '' });
  F.h('input', { type: 'file', 'aria-label': 'f' });
});

test('ui: url_or_nothing gives only what h will write', () => {
  A.equal(F.url_or_nothing('https://example.org/\ud800'), '');
  A.equal(F.url_or_nothing('https://example.org/\u{1F600}'), 'https://example.org/\u{1F600}');
});

const Cells = F.Natural.subtype('Found_Cells', 1, 3);
const Row = F.array_type('Found_Row', Cells, F.Natural);
const Grid = F.array_type('Found_Grid', Cells, Row);

test('arrays: one array in many places is a copy in each', () => {
  const row = Row.filled(0);
  const g = Grid.filled(row);
  g.get(1).set(1, 9);
  A.deepEqual([g.get(1).get(1), g.get(2).get(1), row.get(1)], [9, 0, 0]);
  A.equal(g.to_list().length, 3);
  const Only = F.record('Found_Only', { Row });
  const o = F.array_type('Found_Onlys', Cells, Only).filled(Only.make({ Row: Row.filled(1) }));
  o.get(1).Row.set(1, 9);
  A.equal(o.get(2).Row.get(1), 1);
  // Through a record and a list, and a type narrowed from the array's.
  const Held = F.record('Found_Held', { Row, N: F.Natural });
  const Many = F.list_type('Found_Many', Held, { max: 3 });
  const Narrow = F.subtype('Found_Narrow', Row, (r) => r.get(1) < 9);
  const pair = F.array_type('Found_Pair', Cells, Narrow).filled(Narrow.filled(1));
  pair.get(1).set(2, 5);
  A.equal(pair.get(2).get(2), 1);
  const Nest = F.array_type('Found_Nest', Cells, Many);
  const n = Nest.filled(Many.make([Held.make({ Row: Row.filled(1), N: 7 })]));
  n.get(1)[0].Row.set(1, 9);
  A.equal(n.get(2)[0].Row.get(1), 1);
  A.ok(Many.valid(n.get(2)));
});

test('records: a default array is each record\'s own', () => {
  const given = Row.filled(0);
  const T = F.record('Found_Default', { Row: { type: Row, default: given }, Grid: { type: Grid, default: Grid.filled(given, { constant: true }) } });
  const a = T.make({});
  a.Row.set(1, 9);
  given.set(2, 9);
  const b = T.make({});
  A.deepEqual([b.Row.get(1), b.Row.get(2)], [0, 0]);
  A.ok(Grid.is_constant(b.Grid), 'a constant stays one');
});

test('routes: plain text comes before a parameter, whatever the order', () => {
  const Id = { Id: F.string_type('Found_Id', { min: 1 }) };
  for (const table of [{ Post: { path: '/p/:Id', params: Id }, New: '/p/new' }, { New: '/p/new', Post: { path: '/p/:Id', params: Id } }]) {
    const R = F.routes('R', table);
    A.equal(R.match(R.href('New')).Name, 'New');
    A.equal(R.match('/p/newer').Name, 'Post');
    A.throws(() => R.href('Post', { Id: 'new' }), /R: Post: "\/p\/new" is the address of New/);
  }
  // The plainest soonest: /a/:X before /:X/b, and each address leads back.
  const Q = F.routes('Q', { Two: { path: '/:Id/b', params: Id }, One: { path: '/a/:Id', params: Id }, Home: '/' });
  A.equal(Q.match('/a/b').Name, 'One');
  A.equal(Q.match('/c/b').Name, 'Two');
  A.throws(() => Q.href('Two', { Id: 'a' }), /is the address of One/);
  A.equal(Q.href('One', { Id: 'b' }), '/a/b');
  // With others, longer and shorter, between them.
  const M = F.routes('M', { A: { path: '/p/:Id', params: Id }, B: '/p', C: { path: '/p/:Id/x', params: Id }, D: { path: '/:Id', params: Id }, E: '/p/new', F: '/p/new/x' });
  for (const [at, is] of [['/p', 'B'], ['/q', 'D'], ['/p/new', 'E'], ['/p/old', 'A'], ['/p/new/x', 'F'], ['/p/old/x', 'C']]) A.equal(M.match(at).Name, is, at);
});

test('windows: a list shorter than where it is scrolled shows its last rows', () => {
  A.deepEqual({ ...F.visible_rows({ count: 10, row_height: 20, height: 100, scroll: 1000, extra: 0 }) }, { first: 5, last: 10, before: 100, after: 0 });
  A.deepEqual({ ...F.visible_rows({ count: 2, row_height: 20, height: 100, scroll: 1000, extra: 0 }) }, { first: 0, last: 2, before: 0, after: 0 });
});

test('fetching: a timeout a timer cannot keep is refused; what is not wanted is let go', async () => {
  const allow = ['https://api.example/'];
  A.throws(() => F.fetcher({ allow, timeout_ms: 2 ** 31 }), /at most 2147483647/);
  F.fetcher({ allow, timeout_ms: 2 ** 31 - 1 });
  for (const [init, kind] of [[{ status: 500 }, 'Status'], [{ headers: { 'Content-Type': 'text/html' } }, 'Not_JSON'], [{ headers: { 'Content-Type': 'application/json', 'Content-Length': '99999999' } }, 'Too_Large']]) {
    let cancelled = 0;
    const body = new ReadableStream({ cancel() { cancelled++; } });
    const r = await F.fetcher({ allow, fetch: async () => new Response(body, init) }).get('https://api.example/x', Flag);
    A.equal(r.ok, false);
    A.equal(cancelled, 1, `${kind}: ${r.error.Kind}`);
  }
});

test('json: a type narrowed from Time reads a date as Time does', () => {
  const Recent = F.subtype('Recent', F.Time, (t) => t.Milliseconds > 0);
  const Later = F.subtype('Later', Recent, (t) => t.Milliseconds > 1000);
  A.equal(F.from_json(Later, '2026-01-01T00:00:00Z').Milliseconds, Date.UTC(2026, 0, 1));
  A.throws(() => F.from_json(Later, '1969-01-01T00:00:00Z', 'when'), /when: .*Later|when: .*Recent/);
  A.throws(() => F.from_json(Later, 'soon', 'when'), /when: /);
});

test('json: an array of the wrong length is refused before its elements are read', () => {
  A.throws(() => F.from_json(Row, [1, 2, 'x', 4], 'row'), /row: 4 elements given, 3 needed/);
});

test('testing: a click does what a browser\'s does', () => {
  const S = F.record('Clicks', { Log: F.string_type('Click_Log') });
  const Page = F.component('Clicked', {
    props: Blank, state: S, init: () => S.make({ Log: '' }), messages: { Did: F.string_type('Click_Did') }, update: (s, _m, v) => S.make({ Log: s.Log + v }),
    view: (_p, _s, send) => F.h('div', { on_click: () => send('Did', 'o') },
      F.h('button', { disabled: true, on_click: () => send('Did', 'x') }, F.h('b', { id: 'inner' }, 'no')),
      F.h('button', { id: 'yes', on_click: () => send('Did', 'y') }, 'yes'),
      F.h('button', { id: 'only', on_click: (e) => { e.stopPropagation(); send('Did', 's'); } }, 'only'),
      F.h('fieldset', { disabled: true }, F.h('input', { 'aria-label': 'f', on_input: () => send('Did', 'i'), on_change: () => send('Did', 'c'), on_focus: () => {} })),
      F.h('form', { on_submit: () => send('Did', 'f') }, F.h('button', { type: 'submit' }, F.h('b', { id: 'go' }, 'go')), F.h('button', { type: 'submit', id: 'stop', on_click: (e) => e.preventDefault() }, 'stop'))),
  });
  const page = render(Page, {});
  const after = (f) => {
    const before = page.state().Log.length;
    f();
    return page.state().Log.slice(before);
  };
  A.equal(after(() => page.click(page.find('button'))), '');
  A.equal(after(() => page.click(page.find('#inner'))), '');
  A.equal(after(() => page.click(page.find('#yes'))), 'yo');
  A.equal(after(() => page.click(page.find('#only'))), 's');
  A.equal(after(() => page.click(page.find('#go'))), 'of');
  A.equal(after(() => page.click(page.find('#stop'))), 'o');
  const field = page.find('input');
  A.equal(after(() => { page.type(field, 'x'); page.tick(field); page.choose(field, 'x'); }), '');
  A.deepEqual([field.value, field.checked], ['', false]);
  let heard = 0;
  page.find('fieldset').addEventListener('focus', () => heard++);
  field.fire('focus');
  A.equal(heard, 0, 'focus stays where it is');
});
