// Tests that fault planting (tools/mutants.mjs) showed were missing: each
// catches a fault that every other test let through. Limits exactly, and
// the messages that say what went wrong.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error,
  range, modular, enumeration, real, string_type, Integer, Natural, Boolean as Bool,
  record, array_type, list_type, from_json, Time, Interval, subtype,
  time_of, time_of_date, time_of_iso, iso, earlier, format_time, format_ago,
  h, component, mount, safe_url, url_or_nothing, MESSAGE_BUDGET,
} from '../src/index.js';
import { Fake_Document } from './fake_dom.js';

const CE = Constraint_Error;
const PE = Program_Error;
const Nothing = record('Nothing', {});

function show(c, props = {}) {
  const doc = new Fake_Document();
  const el = doc.createElement('div');
  const errors = [];
  const m = mount(c, props, el, { document: doc, on_error: (e) => errors.push(e) });
  return { el, m, errors };
}
const plain = (name, view, extra = {}) => component(name, {
  props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s, view, ...extra,
});

test('messages show values as they are, briefly', () => {
  A.throws(() => Integer.check(null), /: null is not a number/);
  A.throws(() => Integer.check({}), /an object is not a number/);
  A.throws(() => Integer.check([]), /an array is not a number/);
  A.throws(() => string_type('S1').check(5n), /5n is not a string/);
  A.throws(() => string_type('S2').check(Symbol('x')), /a symbol is not a string/);
  A.throws(() => string_type('S3').check(() => 1), /a function is not a string/);
  A.throws(() => Integer.check('x'.repeat(40)), new RegExp(`"${'x'.repeat(40)}" is not`), 'forty characters are shown whole');
  A.throws(() => Integer.check('x'.repeat(41)), new RegExp(`"${'x'.repeat(40)}…" is not`), 'more are cut');
});

test('the names of types: an object pretending to be a name is refused', () => {
  A.throws(() => range({ toString: () => 'Sneaky' }, 1, 2), PE);
});

test('integer limits, exactly', () => {
  A.equal(range('One', 5, 5).check(5), 5, 'a range of one value');
  A.throws(() => Integer.add(Number.MAX_SAFE_INTEGER, 1), /is outside/);
  A.throws(() => Integer.mul(2 ** 27, 2 ** 27), /is outside/);
  A.equal(Integer.mul(-(2 ** 26), 2 ** 26), -(2 ** 52));
  A.throws(() => Integer.mul(-(2 ** 26), 2 ** 27), CE, '-(2**53): one past the bound');
  for (const op of ['div', 'rem', 'mod']) A.throws(() => Integer[op](1, 0), /division by zero/, op);
  A.equal(Integer.value('9007199254740991'), Number.MAX_SAFE_INTEGER);
  A.throws(() => Integer.value('9007199254740992'), CE);
  A.equal(Integer.subtype('Whole', Integer.first, Integer.last).last, Integer.last, 'a subtype as wide as its type');
  A.equal(Natural.subtype('From_Zero', 0, 5).first, 0);
});

test('modular, enumeration, Boolean and real limits, exactly', () => {
  A.equal(modular('Unit_Mod', 1).check(0), 0, 'modulus 1: only zero');
  A.equal(modular('Bit', 2).and(1, 1), 1, 'modulus 2 has the bit operations');
  const U8 = modular('Octet', 256);
  A.equal(U8.last, 255);
  A.throws(() => U8.check(256), /outside 0 \.\. 255/);
  const C = enumeration('Hue', ['Red', 'Green']);
  A.throws(() => C.val(0.5), CE);
  A.equal(C.less('Red', 'Red'), false);
  A.equal(Bool.first, false);
  A.equal(Bool.last, true);
  const Unit = real('Unit_Real', 0, 1);
  A.equal(Unit.check(0), 0, 'the lower bound belongs');
  A.equal(Unit.check(1), 1);
  A.equal(real('Zero_Real', 0, 0).check(0), 0);
  A.throws(() => Unit.div(1, 0), /division by zero/);
  A.equal(string_type('Exact', { min: 2, max: 2 }).check('ab'), 'ab');
  A.throws(() => string_type('Bad_Min', { min: 1.5 }), PE);
});

test('records, arrays and lists: limits and messages, exactly', () => {
  const P = record('Pair_R', { X: Integer, Y: Integer });
  A.throws(() => P.make({ X: 1 }), /Y is missing/);
  const p = P.make({ X: 1, Y: 2 });
  A.throws(() => P.with(p, { Z: 1 }), /no field Z/);
  A.throws(() => record('Null_Fields', null), PE);
  const Row = array_type('Row_R', range('Row_Index', 1, 3), Natural);
  A.throws(() => Row.make([1, 2, 3, 4]), /4 elements given, 3 needed/);
  A.ok(Row.is_constant(Row.filled(0, { constant: true })));
  A.equal(Row.is_constant(Row.filled(0)), false);
  A.ok(array_type('Biggest', range('Big_Index', 1, 2 ** 24), Natural), 'exactly 2**24 elements is allowed');
  A.throws(() => array_type('Too_Big', range('Bigger_Index', 0, 2 ** 24), Natural), PE);
  const L = list_type('Ints', Integer, { max: 3 });
  A.equal(list_type('None_Allowed', Integer, { max: 0 }).make([]).length, 0);
  A.throws(() => L.make([1, , 3]), /hole/);
  const l = L.make([10, 20, 30]);
  A.deepEqual([...L.remove_at(l, 1)], [10, 30]);
  A.deepEqual([...L.remove_at(l, 2)], [10, 20]);
  A.deepEqual([...L.replace_at(l, 0, 5)], [5, 20, 30]);
  for (const bad of [-1, 3, 1.5, '1']) {
    A.throws(() => L.remove_at(l, bad), /no element/, String(bad));
    A.throws(() => L.replace_at(l, bad, 1), /no element/, String(bad));
  }
  A.throws(() => L.check(Object.freeze(Object.defineProperty([], 0, { get: () => 1, enumerable: true }))), /getter|holes/);
});

test('from_json: limits and messages, exactly', () => {
  const L = list_type('Three_Max', Integer, { max: 3 });
  A.equal(from_json(L, [1, 2, 3]).length, 3, 'exactly max is allowed');
  A.throws(() => from_json(L, [1, 2, 3, 4]), /4 elements, more than 3/);
  const R = record('When_R', { At: Time });
  A.throws(() => from_json(R, { At: 'soon' }), /When_R\.At: "soon" is not an ISO 8601/);
  // A part's message is prefixed with where it is, once.
  const Outer = record('Outer_R', { In: record('Inner_R', { N: Natural }) });
  const e = (() => { try { from_json(Outer, { In: { N: -1 } }); } catch (x) { return x; } })();
  A.ok(e instanceof CE);
  A.equal(e.message.split('Outer_R.In.N').length, 2, e.message);
  // Not a Constraint_Error: passed on as it is.
  const Weird = record('Weird_R', { N: Natural }, { invariant: () => 'maybe' });
  A.throws(() => from_json(Weird, { N: 1 }), PE);
});

test('time limits, exactly', () => {
  A.equal(iso(time_of_iso('0001-01-01T00:00:00Z')), '0001-01-01T00:00:00.000Z', 'year 1 is allowed');
  A.equal(iso(time_of_iso('2026-12-31T23:59:59Z')), '2026-12-31T23:59:59.000Z');
  A.equal(iso(time_of_iso('2026-12-31T00:00:00+23:59')), '2026-12-30T00:01:00.000Z');
  A.throws(() => time_of_iso('2026-12-31T00:00:00+24:00'), CE);
  A.throws(() => time_of_iso('2026-12-31T00:00:00+00:60'), CE);
  A.throws(() => time_of_iso(5), /5 is not a string/);
  A.throws(() => time_of_date(new Date(NaN)), /an invalid Date/);
  const t = time_of(0);
  A.equal(earlier(t, t), false);
  A.throws(() => format_time(t, { date: 'huge' }), /not full, long, medium or short/);
  A.throws(() => format_time(t, { zone: 5 }), /a time zone must be a name/);
  A.equal(format_ago(time_of(0), time_of(10_000), { locale: 'en' }), '10 seconds ago', 'ten seconds is no longer now');
  A.equal(format_ago(time_of(0), time_of(9_999), { locale: 'en' }), 'now');
  A.equal(format_ago(time_of(0), time_of(60_000), { locale: 'en' }), '1 minute ago');
  A.equal(Interval.check(2 ** 31 - 1), 2 ** 31 - 1);
  A.throws(() => Interval.check(2 ** 31), CE);
  A.throws(() => Interval.check(15), CE);
});

test('addresses: a picture\'s data: only when asked, only for img src', () => {
  const png = 'data:image/png;base64,AA';
  A.equal(safe_url(png), false);
  A.equal(safe_url(png, true), true);
  A.equal(url_or_nothing(png), '');
  A.equal(url_or_nothing(png, true), png);
  A.throws(() => h('input', { type: 'image', src: png }), CE, 'only <img> may show a data: picture');
});

test('elements: the remaining refusals, each its own', () => {
  A.throws(() => h('p', null, true), PE, 'true is not something to show');
  A.throws(() => h({ kind: 'component', name: 'Fake' }), PE, 'a look-alike is not a component');
  A.throws(() => h('textarea', null, 'text'), /give its text as value/);
  A.ok(h('textarea', { value: 'x' }));
  A.throws(() => h('li', { key: NaN }), PE);
  A.throws(() => h('li', { key: Infinity }), PE);
  A.throws(() => h('div', { title: NaN }), /title is NaN/);
  A.throws(() => h('div', { title: Infinity }), CE);
  A.equal(h('div', { title: 5 }).attrs.title, '5');
  A.throws(() => h('a', { href: '/', target: 'elsewhere' }), /no target/);
  A.throws(() => component('Null_Spec', null), PE);
  A.throws(() => mount({ kind: 'component', name: 'Fake' }, {}, new Fake_Document().createElement('div')), /mount takes a component/);
});

test('a view must return one frozen element or component', () => {
  for (const bad of [null, 5, 'text', [h('p')], { kind: 'x' }]) {
    A.throws(() => show(plain('Bad_View', () => bad)), /view must return one element or component/, String(bad));
  }
});

test('boolean attributes are written empty', () => {
  const { el } = show(plain('Disabled', () => h('button', { disabled: true, hidden: false }, 'x')));
  A.equal(el.find('button').getAttribute('disabled'), '');
  A.equal(el.find('button').hasAttribute('hidden'), false);
});

test('a field with no value keeps what it has', () => {
  const { el } = show(plain('No_Value', () => h('input', { type: 'text', 'aria-label': 'Field' })));
  A.equal(el.find('input').value, '', 'not the word undefined');
});

test('textarea and select show the state', () => {
  const Form = component('Text_Form', {
    props: Nothing, state: record('Text_Form_State', { T: string_type('Form_Text') }),
    init: () => Form.state.make({ T: 'a' }), messages: { Set: string_type('Form_Text_In') },
    update: (s, _n, v) => Form.state.with(s, { T: v }),
    view: (_p, s) => h('form', null, h('textarea', { value: s.T, 'aria-label': 'Text' }), h('select', { value: s.T, 'aria-label': 'Choice' }, h('option', { value: 'a' }, 'a'), h('option', { value: 'b' }, 'b'))),
  });
  const { el, m } = show(Form);
  const ta = el.find('textarea');
  const sel = el.find('select');
  A.equal(ta.value, 'a');
  A.equal(sel.value, 'a');
  ta.value = 'typed';
  sel.value = 'b';
  m.send('Set', 'a');
  A.equal(ta.value, 'a');
  A.equal(sel.value, 'a');
});

test('a handler taken away is gone, and one given later works', () => {
  let clicks = 0;
  const Toggle = component('Toggle_Handler', {
    props: Nothing, state: record('Toggle_Handler_State', { On: Bool }), init: () => Toggle.state.make({ On: true }),
    messages: { Set: Bool }, update: (s, _n, v) => Toggle.state.with(s, { On: v }),
    view: (_p, s) => h('button', s.On ? { on_click: () => { clicks++; } } : null, 'x'),
  });
  const { el, m } = show(Toggle);
  const b = el.find('button');
  b.fire('click');
  m.send('Set', false);
  b.fire('click');
  A.equal(clicks, 1);
  A.equal(b.listeners.get('click').size, 0, 'the listener itself is removed');
  m.send('Set', true);
  b.fire('click');
  A.equal(clicks, 2);
});

test('a different component in the same place is a new one, with its own state', () => {
  const counter = (name) => {
    const C = component(name, {
      props: Nothing, state: record(`${name}_State`, { N: Natural }), init: () => C.state.make({ N: 0 }),
      messages: { Go: null }, update: (s) => C.state.with(s, { N: s.N + 1 }),
      view: (_p, s, send) => h('button', { on_click: () => send('Go') }, `${name} ${s.N}`),
    });
    return C;
  };
  const First = counter('First');
  const Second = counter('Second');
  const Host = component('Swap_Host', {
    props: Nothing, state: record('Swap_Host_State', { Which: Natural, Key: Natural }),
    init: () => Host.state.make({ Which: 0, Key: 0 }),
    messages: { Swap: Natural, Rekey: Natural },
    update: (s, n, v) => Host.state.with(s, n === 'Swap' ? { Which: v } : { Key: v }),
    view: (_p, s) => h('div', null, h(s.Which ? Second : First, { key: s.Key })),
  });
  const { el, m } = show(Host);
  el.find('button').fire('click');
  A.equal(el.find('button').html, '<button type="button">First 1</button>');
  m.send('Swap', 1);
  A.equal(el.find('button').html, '<button type="button">Second 0</button>');
  el.find('button').fire('click');
  m.send('Rekey', 1);
  A.equal(el.find('button').html, '<button type="button">Second 0</button>', 'a new key: a new instance');
});

test('set_props after a nested root changed kind', () => {
  let flip;
  const Inner = component('Inner_Flip', {
    props: Nothing, state: record('Inner_Flip_State', { B: Bool }), init: () => Inner.state.make({ B: false }),
    messages: { Flip: null }, update: (s) => Inner.state.with(s, { B: !s.B }),
    view: (_p, s, send) => { flip = () => send('Flip'); return h(s.B ? 'b' : 'i', null, 'x'); },
  });
  const Top = component('Top_Flip', {
    props: record('Top_Flip_Props', { N: Natural }), state: Nothing, init: () => Nothing.make({}), messages: {},
    update: (s) => s, view: () => h(Inner),
  });
  const { el, m } = show(Top, { N: 0 });
  flip();
  A.equal(el.html, '<div><b>x</b></div>');
  m.set_props({ N: 1 });   // the top's node must be the new <b>, not the old <i>
  A.equal(el.html, '<div><b>x</b></div>');
  flip();
  m.set_props({ N: 2 });
  A.equal(el.html, '<div><i>x</i></div>');
});

test('a message queued for a removed component never runs its update', () => {
  const ran = [];
  let child_send;
  const Child = component('Removed_Child', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: { Go: null },
    update: (s) => { ran.push('child'); return s; },
    view: (_p, _s, send) => { child_send = send; return h('span'); },
  });
  const Parent = component('Removing_Parent', {
    props: Nothing, state: record('Removing_State', { On: Bool }), init: () => Parent.state.make({ On: true }),
    messages: { Off: null }, update: (s) => { child_send('Go'); return Parent.state.with(s, { On: false }); },
    view: (_p, s) => h('div', null, s.On ? h(Child) : 'gone'),
  });
  const { m } = show(Parent);
  m.send('Off');
  A.deepEqual(ran, []);
});

test('a component from a refused change was never on the page', () => {
  let saved;
  const Kept = component('Never_Shown', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: { Go: null }, update: (s) => s,
    view: (_p, _s, send) => { saved = send; return h('span'); },
  });
  const Bad = plain('Bad_Link_View', () => h('a', { href: 'javascript:x' }));
  const Outer = component('Refuser', {
    props: Nothing, state: record('Refuser_State', { On: Bool }), init: () => Outer.state.make({ On: false }),
    messages: { On: null }, update: (s) => Outer.state.with(s, { On: true }),
    // Kept's view runs, then Bad's fails: the whole change is refused.
    view: (_p, s) => h('div', null, s.On ? [h(Kept), h(Bad)] : 'off'),
  });
  const { m, errors } = show(Outer);
  m.send('On');
  A.equal(errors.length, 1);
  A.throws(() => saved('Go'), /not on the page/);
});

test('the message budget is exactly MESSAGE_BUDGET', () => {
  let echo;
  const Loop = component('Exact_Loop', {
    props: Nothing, state: record('Exact_Loop_State', { N: Natural }), init: () => Loop.state.make({ N: 0 }),
    messages: { Again: null },
    update: (s) => { echo(); return Loop.state.with(s, { N: s.N + 1 }); },
    view: (_p, _s, send) => { echo = () => send('Again'); return h('p'); },
  });
  const { m, errors } = show(Loop);
  m.send('Again');
  A.equal(errors.length, 1);
  A.equal(m.state().N, MESSAGE_BUDGET, 'every message up to the budget handled, none past it');
});

test('a component that shows itself through a keyed list is stopped too', () => {
  const Deep = plain('Deep_Keyed', () => h('ul', null, h('li', { key: 1 }, h(Deep))));
  A.throws(() => show(Deep), /more than 1000 deep/);
});

test('a component above a swapped root, handling its own message, swaps from the right node', () => {
  let flip_inner;
  let own_middle;
  const Inner = component('Inner_Swap', {
    props: Nothing, state: record('Inner_Swap_State', { B: Bool }), init: () => Inner.state.make({ B: false }),
    messages: { Flip: null }, update: (s) => Inner.state.with(s, { B: !s.B }),
    view: (_p, s, send) => { flip_inner = () => send('Flip'); return h(s.B ? 'b' : 'i', null, 'inner'); },
  });
  // Middle shows Inner directly (so they share a node) until its own message, then a <p>.
  const Middle = component('Middle_Swap', {
    props: Nothing, state: record('Middle_Swap_State', { Own: Bool }), init: () => Middle.state.make({ Own: false }),
    messages: { Own: null }, update: (s) => Middle.state.with(s, { Own: true }),
    view: (_p, s, send) => { own_middle = () => send('Own'); return s.Own ? h('p', null, 'middle') : h(Inner); },
  });
  // Under elements, so the walk must go through them to find Middle.
  const Page = plain('Swap_Page', () => h('main', null, h('section', null, h(Middle))));
  const { el, errors } = show(Page);
  flip_inner();
  A.equal(el.html, '<div><main><section><b>inner</b></section></main></div>');
  own_middle();
  A.equal(errors.length, 0);
  A.equal(el.html, '<div><main><section><p>middle</p></section></main></div>');
});

test('a tree 1000 deep is allowed, 1001 is not', () => {
  const nest = (n) => (n === 1 ? h('div') : h('div', null, nest(n - 1)));
  A.ok(show(plain('Deep_1000', () => nest(1000))));
  A.throws(() => show(plain('Deep_1001', () => nest(1001))), /more than 1000 deep/);
});

test('check refuses a hand-made frozen record with an extra field', () => {
  const P = record('Pair_Check', { X: Integer });
  A.throws(() => P.check(Object.freeze({ X: 1, Z: 2 })), /no field Z/);
});

test('from_json passes a mistake in the program on as it is, from any depth', () => {
  const Inner = record('Bad_Inner', { N: Natural }, { invariant: () => 'maybe' });
  const Outer = record('Bad_Outer', { In: Inner });
  A.throws(() => from_json(Outer, { In: { N: 1 } }), (e) => e instanceof PE && !(e instanceof CE));
});

test('from_json turns away a list that is too long before reading any of it', async () => {
  const { subtype } = await import('../src/index.js');
  let read = 0;
  const Counted = subtype('Counted', Integer, () => { read++; return true; });
  const L = list_type('Counted_List', Counted, { max: 3 });
  A.throws(() => from_json(L, new Array(1000).fill(1)), /more than 3/);
  A.equal(read, 0);
});

test('year 0000 is no such moment', () => {
  A.throws(() => time_of_iso('0000-06-01'), /names no such moment/);
});

test('a frozen look-alike from a view is refused', () => {
  A.throws(() => show(plain('Look_Alike', () => Object.freeze({ kind: 'element' }))), /view must return/);
});

test('the last of the checks: long strings, two-digit fractions, mount options', () => {
  const Short = string_type('Short_Text', { max: 3 });
  A.throws(() => Short.check('abcdefg'), /longer than 3 characters/, 'more than twice as long: refused at once');
  A.equal(Short.check('😀😀😀'), '😀😀😀', 'six code units, three characters');
  A.equal(iso(time_of_iso('2026-12-31T12:00:00.12Z')), '2026-12-31T12:00:00.120Z');
  A.equal(iso(time_of_iso('2026-12-31T12:00:00.1Z')), '2026-12-31T12:00:00.100Z');
  A.equal(iso(time_of_iso('2026-12-31T12:00:00.123Z')), '2026-12-31T12:00:00.123Z');
  const C = plain('Options_Check', () => h('p'));
  const host = new Fake_Document().createElement('div');
  A.throws(() => mount(C, {}, host, new (class Options {})()), /options must be a plain object/);
  A.throws(() => mount(C, {}, host, { on_error: 'log' }), /on_error must be a function/);
  const L = list_type('Same_Length', Integer);
  A.equal(L.equal(L.make([1, 2]), L.make([1, 3])), false);
  A.equal(L.equal(L.make([1, 2]), L.make([1, 2])), true);
});

test('a list of records compares them by the record type\'s equal', () => {
  const Pt = record('List_Point', { X: Integer });
  const Pts = list_type('List_Points', Pt);
  A.equal(Pts.equal(Pts.make([Pt.make({ X: 1 })]), Pts.make([Pt.make({ X: 1 })])), true, 'equal, though not the same object');
  A.equal(Pts.equal(Pts.make([Pt.make({ X: 1 })]), Pts.make([Pt.make({ X: 2 })])), false);
  A.equal(Pts.equal(Pts.make([Pt.make({ X: 1 })]), Pts.make([Pt.make({ X: 1 }), Pt.make({ X: 1 })])), false, 'lengths differ');
});

test('addresses: the first of : / ? # decides, and the scheme is read case-blind', () => {
  for (const [u, want] of [
    ['1a:b', false], [':x', false], ['a/b:c', true], ['a?b:c', true], ['a#b:c', true], ['/x:y', true],
    ['plain', true], ['', true], ['  \u0001 /x', true], [' \tjava\nscript:x', false],
    ['HTTPS://x', true], ['MailTo:x', true], ['Ftp://x', false], ['http\u0130:x', false],
  ]) A.equal(safe_url(u), want, JSON.stringify(u));
  A.equal(safe_url('DATA:IMAGE/PNG;base64,AA', true), true);
  A.equal(safe_url('  data:image/gif,AA', true), true, 'spaces in front are dropped');
  A.equal(safe_url('data:image/pngX,AA', true), false, 'png, then ; or , only');
  A.equal(safe_url('data:image/svg+xml,<svg>', true), false);
  A.equal(safe_url('data:image/png', true), false, 'no data at all');
  A.equal(safe_url('data:image/undefined,AA', true), false, 'only the four kinds: never one past the list');
});

test('rel words are split at every kind of space, and none is lost', () => {
  A.equal(h('a', { href: '/', target: '_blank', rel: 'external' }).attrs.rel, 'external noopener noreferrer');
  for (const space of [' ', '\t', '\n', '\f', '\r']) {
    A.equal(h('a', { href: '/', target: '_blank', rel: `x${space}noopener` }).attrs.rel, 'x noopener noreferrer', JSON.stringify(space));
  }
  A.equal(h('a', { href: '/', target: '_blank', rel: '  ' }).attrs.rel, 'noopener noreferrer');
});

test('lists and arrays are made only from arrays', () => {
  const Row = array_type('Row_Of_Three', range('Row_Three', 1, 3), string_type('Row_Letter'));
  A.throws(() => Row.make('abc'), /is not a list/);
  const Strs = list_type('Letters', string_type('Letter'));
  A.throws(() => Strs.make('ab'), /is not a list/);
});

test('a component\'s messages and every must be plain objects', () => {
  const base = { props: Nothing, state: Nothing, init: () => Nothing.make({}), update: (s) => s, view: () => h('p') };
  const odd = Object.create(Object.create(null));
  A.throws(() => component('Odd_Messages', { ...base, messages: odd }), /messages must be a plain object/);
  A.throws(() => component('Odd_Every', { ...base, messages: {}, every: odd }), /every must be a plain object/);
});
