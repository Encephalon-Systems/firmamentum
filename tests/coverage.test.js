// Every branch the other tests left unreached (measured with
// npm run coverage). Real paths first, then each guard against misuse.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, contract,
  range, modular, enumeration, real, string_type, subtype, Integer, Natural,
  record, array_type, list_type, from_json, Time,
  time_of_date, time_of_iso, format_time, format_ago, clock,
  h, component, mount, safe_url,
} from '../src/index.js';
import { Fake_Document } from './fake_dom.js';

const CE = Constraint_Error;
const PE = Program_Error;
const Nothing = record('Nothing', {});

function host() {
  const doc = new Fake_Document();
  return { doc, el: doc.createElement('div') };
}
function show(c, props, opts = {}) {
  const { doc, el } = host();
  const errors = [];
  const m = mount(c, props, el, { document: doc, on_error: (e) => errors.push(e), ...opts });
  return { doc, el, m, errors };
}

// ------------------------------------------------- real paths, untested before

// A component whose outer element changes kind with its state.
const Shape = component('Shape', {
  props: Nothing,
  state: record('Shape_State', { Bold: Natural }),
  init: () => Shape.state.make({ Bold: 0 }),
  messages: { Flip: null },
  update: (s) => Shape.state.with(s, { Bold: 1 - s.Bold }),
  view: (_p, s, send) => h(s.Bold ? 'b' : 'i', { on_click: () => send('Flip') }, s.Bold ? 'bold' : 'plain'),
});

test('a root that changes kind is swapped in, through every component that shows it', () => {
  // Wrapper's view is Shape itself: Wrapper's node is Shape's node.
  const Wrapper = component('Wrapper', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: { Again: null }, update: (s) => s,
    view: () => h(Shape),
  });
  const Page = component('Shape_Page', {
    props: Nothing, state: record('Shape_Page_State', { N: Natural }), init: () => Page.state.make({ N: 0 }),
    messages: { Bump: null }, update: (s) => Page.state.with(s, { N: s.N + 1 }),
    view: (_p, s, send) => h('main', null, h('p', { on_click: () => send('Bump') }, String(s.N)), h(Wrapper)),
  });
  const { el, errors } = show(Page, {});
  A.equal(el.html, '<div><main><p>0</p><i>plain</i></main></div>');
  el.find('i').fire('click');
  A.equal(el.html, '<div><main><p>0</p><b>bold</b></main></div>');
  // The parent redraws: it must find the new node, not the old one.
  el.find('p').fire('click');
  A.equal(el.html, '<div><main><p>1</p><b>bold</b></main></div>');
  el.find('b').fire('click');
  A.equal(el.html, '<div><main><p>1</p><i>plain</i></main></div>');
  A.equal(errors.length, 0);
});

test('the top component\'s root changing kind replaces it in the host', () => {
  const { el, m } = show(Shape, {});
  el.find('i').fire('click');
  A.equal(el.html, '<div><b>bold</b></div>');
  A.equal(el.childNodes.length, 1);
  m.unmount();
  A.equal(el.childNodes.length, 0);
});

test('set_props that changes the root\'s kind replaces it in the host', () => {
  const Either = component('Either', {
    props: record('Either_Props', { Bold: Natural }), state: Nothing, init: () => Nothing.make({}), messages: {},
    update: (s) => s, view: (p) => h(p.Bold ? 'b' : 'i', null, 'x'),
  });
  const { el, m } = show(Either, { Bold: 0 });
  m.set_props({ Bold: 1 });
  A.equal(el.html, '<div><b>x</b></div>');
});

test('a child component replaced by another kind of node is retired', () => {
  let saved;
  const Child = component('Child', {
    props: Nothing, state: record('Child_State', { N: Natural }), init: () => Child.state.make({ N: 0 }),
    messages: { Go: null }, update: (s) => Child.state.with(s, { N: s.N + 1 }),
    view: (_p, s, send) => { saved = send; return h('span', null, String(s.N)); },
  });
  const Holder = component('Holder', {
    props: Nothing, state: record('Holder_State', { On: Natural }), init: () => Holder.state.make({ On: 1 }),
    messages: { Set: Natural }, update: (s, _n, v) => Holder.state.with(s, { On: v }),
    view: (_p, s) => (s.On ? h(Child) : h('em', null, 'none')),
  });
  const { el, m } = show(Holder, {});
  const child_send = saved;
  m.send('Set', 0);
  A.equal(el.html, '<div><em>none</em></div>');
  A.throws(() => child_send('Go'), PE, 'the child is gone');
});

test('a message queued for a component that is gone by its turn is dropped', () => {
  let child_send;
  const Child = component('Queued_Child', {
    props: Nothing, state: record('Queued_State', { N: Natural }), init: () => Child.state.make({ N: 0 }),
    messages: { Go: null }, update: (s) => Child.state.with(s, { N: s.N + 1 }),
    view: (_p, s, send) => { child_send = send; return h('span', null, String(s.N)); },
  });
  const Parent = component('Queued_Parent', {
    props: Nothing, state: record('Queued_Parent_State', { On: Natural }), init: () => Parent.state.make({ On: 1 }),
    messages: { Off: null },
    // Handling Off, the parent asks the child for a change, then removes it.
    update: (s) => { child_send('Go'); return Parent.state.with(s, { On: 0 }); },
    view: (_p, s, send) => h('div', null, s.On ? h(Child) : 'gone', h('button', { on_click: () => send('Off') }, 'off')),
  });
  const { el, errors } = show(Parent, {});
  el.find('button').fire('click');
  A.equal(errors.length, 0, 'not an error: the child went before its turn');
  A.equal(el.find('div').childNodes[0].html, 'gone');
});

test('a timer that fires after its component is gone does nothing', () => {
  const ticks = [];
  const Ticker = component('Ticker', {
    props: Nothing, state: record('Ticker_State', { N: Natural }), init: () => Ticker.state.make({ N: 0 }),
    messages: { Tick: null }, every: { Tick: 100 }, update: (s) => Ticker.state.with(s, { N: s.N + 1 }),
    view: (_p, s) => h('p', null, String(s.N)),
  });
  // A clock that, like a real one, may still call a tick it was told to stop.
  const timers = { set_interval: (f) => { ticks.push(f); return ticks.length; }, clear_interval: () => {}, now: () => 0 };
  const { m } = show(Ticker, {}, { timers });
  ticks[0]();
  A.equal(m.state().N, 1);
  m.unmount();
  ticks[0]();
  A.equal(m.state().N, 1);
});

test('checked and selected show the state', () => {
  const Form = component('Choices', {
    props: Nothing, state: record('Choices_State', { On: Natural }), init: () => Form.state.make({ On: 1 }),
    messages: { Set: Natural }, update: (s, _n, v) => Form.state.with(s, { On: v }),
    view: (_p, s) => h('form', null,
      h('input', { type: 'checkbox', checked: s.On === 1, 'aria-label': 'On' }),
      h('select', { 'aria-label': 'Choice' }, h('option', { value: 'a', selected: s.On === 1 }, 'a'), h('option', { value: 'b', selected: s.On === 0 }, 'b'))),
  });
  const { el, m } = show(Form, {});
  const box = el.find('input');
  A.equal(box.checked, true);
  box.checked = false;   // the visitor clicks
  m.send('Set', 1);      // the state still says on
  A.equal(box.checked, true);
  m.send('Set', 0);
  A.equal(box.checked, false);
  A.equal(el.find('option', 1).selected, true);
  A.equal(el.find('option', 0).selected, false);
});

test('mount empties the host first; the default error route throws outside a browser', () => {
  const { doc, el } = host();
  el.appendChild(doc.createTextNode('old content'));
  const Boom = component('Boom', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: { Go: null },
    update: () => { throw new CE('no'); }, view: (_p, _s, send) => h('button', { on_click: () => send('Go') }, 'x'),
  });
  const m = mount(Boom, {}, el, { document: doc });
  A.equal(el.html, '<div><button type="button">x</button></div>');
  A.equal(typeof globalThis.reportError, 'undefined', 'Node has no reportError: the error is thrown');
  A.throws(() => m.send('Go'), CE);
  // A browser has one: the error is reported there.
  const reported = [];
  globalThis.reportError = (e) => reported.push(e);
  try {
    m.send('Go');
  } finally {
    delete globalThis.reportError;
  }
  A.equal(reported.length, 1);
  A.ok(reported[0] instanceof CE);
});

test('mount uses the host\'s own document by default', () => {
  const { doc, el } = host();
  el.ownerDocument = doc;
  mount(Shape, {}, el, { on_error: () => {} });
  A.equal(el.html, '<div><i>plain</i></div>');
});

test('set_props and send after unmount, and set_props during a change, are refused', () => {
  let m;
  const Rude = component('Rude_Props', {
    props: record('Rude_Props_Props', { N: Natural }), state: Nothing, init: () => Nothing.make({}),
    messages: { Go: null }, update: (s) => { m.set_props({ N: 1 }); return s; },
    view: (_p, _s, send) => h('button', { on_click: () => send('Go') }, 'x'),
  });
  const shown = show(Rude, { N: 0 });
  m = shown.m;
  shown.el.find('button').fire('click');
  A.equal(shown.errors.length, 1);
  A.match(shown.errors[0].message, /set_props during a change/);
  m.unmount();
  m.unmount();   // twice is fine
  A.throws(() => m.set_props({ N: 2 }), PE);
  A.throws(() => m.send('Go'), PE);
});

test('a component that shows itself without end is stopped', () => {
  const Mirror = component('Mirror', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s,
    view: () => h('div', null, h(Mirror)),
  });
  A.throws(() => show(Mirror, {}), /more than 1000 deep/);
});

test('arrays read back through every way they offer', () => {
  const Day = enumeration('Weekday', ['Mon', 'Tue', 'Wed']);
  const Hours = array_type('Day_Hours', Day, Natural);
  const a = Hours.make([1, 2, 3]);
  A.equal(a.first, 'Mon');
  A.equal(a.last, 'Wed');
  A.deepEqual(a.to_list(), [1, 2, 3]);
  A.ok(Object.isFrozen(a.to_list()));
  A.equal(Hours.image(a), '(1, 2, 3)');
  A.ok(Hours.valid(a) && !Hours.valid([1, 2, 3]) && !Hours.valid(null));
  A.ok(Hours.equal(a, Hours.make([1, 2, 3])) && !Hours.equal(a, Hours.filled(0)));
  A.equal(Hours.is_constant(a), false);
  A.throws(() => Hours.make([1, 'x', 3]), /Day_Hours \(Tue\)/);
  A.throws(() => Hours.make('abc'), CE);
  // An array of records compares through the records' own equal.
  const P = record('Cell', { X: Integer });
  const Grid = array_type('Grid', range('Two', 1, 2), P);
  A.ok(Grid.equal(Grid.make([P.make({ X: 1 }), P.make({ X: 2 })]), Grid.make([P.make({ X: 1 }), P.make({ X: 2 })])));
});

test('records and lists: the rest of their checks', () => {
  const Inner = record('Inner', { X: Integer });
  const Outer = record('Outer', { In: Inner, N: Natural });
  const o = Outer.make({ In: Inner.make({ X: 1 }), N: 0 });
  A.ok(Outer.equal(o, Outer.make({ In: Inner.make({ X: 1 }), N: 0 })), 'nested records compare by their fields');
  A.equal(Outer.field_type('N'), Natural);
  A.throws(() => Outer.field_type('Nope'), PE);
  A.throws(() => Outer.with(o, 5), CE);
  A.throws(() => Outer.with(o, { Nope: 1 }), CE);
  // A frozen object with a getter, or missing a field, is not a value.
  const getter = Object.freeze(Object.defineProperty({ N: 0 }, 'In', { get: () => Inner.make({ X: 1 }), enumerable: true }));
  A.throws(() => Outer.check(getter), /getter/);
  A.throws(() => Outer.check(Object.freeze({ N: 0 })), /In is missing/);
  A.throws(() => Outer.check(Object.freeze({ In: Inner.make({ X: 1 }), N: 0, [Symbol('s')]: 1 })), /no field/);
  A.throws(() => record('R', [], {}), PE);
  A.throws(() => record('R', {}, { colour: 1 }), PE);
  A.throws(() => record('R', {}, { invariant: 'yes' }), PE);
  A.throws(() => record('R', { X: { type: Integer, default: 1.5 } }), /default/);
  A.throws(() => record('R', { X: 5 }), PE);
  A.throws(() => record('9R', {}), PE);
  A.throws(() => record('R', { '9x': Integer }), PE);
  const Bad_Inv = record('Bad_Inv', { X: Integer }, { invariant: () => 1 });
  A.throws(() => Bad_Inv.make({ X: 1 }), PE);
  // Lists of lists, and lists whose elements have no equal of their own.
  const Nums = list_type('Nums', Integer);
  A.equal(Nums.max, 2 ** 24);
  A.ok(Nums.equal(Nums.make([1, 2]), Nums.make([1, 2])) && !Nums.equal(Nums.make([1]), Nums.make([2])));
  A.equal(Nums.image(Nums.make([1, 2])), '[1, 2]');
  A.throws(() => Nums.make('12'), CE);
  A.throws(() => Nums.replace_at(Nums.make([1]), 3, 1), CE);
  A.throws(() => list_type('L', Integer, { max: -1 }), PE);
  A.throws(() => array_type('A', Integer.subtype('Index_Small', 1, 2), 'x'), PE);
});

test('from_json: arrays, and replies of the wrong shape', () => {
  const Week = array_type('Week_Days', range('Seven', 1, 7), Natural);
  const w = from_json(Week, [1, 2, 3, 4, 5, 6, 7]);
  A.equal(w.get(7), 7);
  A.throws(() => from_json(Week, { 0: 1 }), /not a list/);
  A.throws(() => from_json(Week, [1, 2]), /Week_Days/);
  const R = record('Reply', { At: Time });
  A.throws(() => from_json(R, [1]), /not an object/);
  A.throws(() => from_json(R, null), /not an object/);
  A.ok(from_json(R, Object.assign(Object.create(null), { At: '2026-01-01' })).At, 'an object with no prototype is plain data');
  A.throws(() => from_json(R, { At: { Milliseconds: 'x' } }), /Reply\.At/);
});

test('integer and modular operations not yet used', () => {
  const Small = range('Small_Range', -10, 10);
  A.ok(Small.in(3) && !Small.in(11));
  A.equal(Small.abs(-7), 7);
  A.equal(Small.succ(9), 10);
  A.equal(Small.pred(-9), -10);
  A.equal(Small.min(3, -4), -4);
  A.equal(Small.max(3, -4), 3);
  A.equal(Small.sub(-5, 5), -10);
  A.throws(() => Small.mod(1, 0), CE);
  A.throws(() => Small.rem(1, 0), CE);
  A.equal(Small.mod(7, 3), 1);
  A.equal(Small.mod(-6, 3), 0, 'an exact multiple: zero, not the divisor');
  A.throws(() => Small.value(5), CE);
  A.throws(() => range('R', 1.5, 2), PE);
  A.throws(() => range('R', 3, 2), PE);
  const U8 = modular('Byte8', 256);
  A.equal(U8.neg(1), 255);
  A.equal(U8.div(7, 2), 3);
  A.equal(U8.mod(7, 4), 3);
  A.throws(() => U8.div(1, 0), CE);
  A.throws(() => U8.mod(1, 0), CE);
  A.equal(U8.or(0xf0, 0x0f), 0xff);
  A.equal(U8.shift_right(0x80, 7), 1);
  A.throws(() => U8.check('1'), CE);
  A.throws(() => U8.check(1.5), CE);
  A.throws(() => modular('M', 0), PE);
});

test('enumerations, reals, strings and subtypes: the rest', () => {
  const Size = enumeration('Size', ['Small', 'Large']);
  A.equal(Size.pred('Large'), 'Small');
  A.throws(() => Size.pred('Small'), CE);
  A.deepEqual([...Size.values()], ['Small', 'Large']);
  A.throws(() => Size.value(1), CE);
  A.throws(() => Size.value('medium'), CE);
  A.throws(() => enumeration('E', []), PE);
  A.throws(() => enumeration('E', 'AB'), PE);
  const R = real('Ratio', -1, 1);
  A.equal(R.sub(0.5, 0.25), 0.25);
  A.equal(R.mul(0.5, 0.5), 0.25);
  A.equal(R.div(0.5, 1), 0.5);
  A.throws(() => R.div(1, 0), CE);
  A.throws(() => R.check('1'), CE);
  A.throws(() => real('R', 2, 1), PE);
  A.throws(() => real('R', 0, Infinity), PE);
  A.throws(() => string_type('S', { min: 3, max: 2 }), PE);
  A.throws(() => string_type('S', { pattern: 'abc' }), PE);
  A.throws(() => string_type('S', { min: -1 }), PE);
  A.throws(() => subtype('S', Integer, 'yes'), PE);
  // A subtype keeps its base's operations and image.
  const Even = subtype('Even_Number', Integer, (v) => v % 2 === 0);
  A.equal(Even.image(4), '4');
  A.equal(Even.first, Integer.first);
  A.throws(() => Even.check(1.5), /whole number/);
  A.throws(() => range('a__b', 1, 2), PE, 'not an Ada identifier');
  A.throws(() => range('ab_', 1, 2), PE);
  A.throws(() => range(5, 1, 2), PE);
});

test('contracts: the misuse checks', () => {
  A.throws(() => contract('', {}, () => 1), PE);
  A.throws(() => contract(5, {}, () => 1), PE);
  A.throws(() => contract('F', {}, 'body'), PE);
  A.throws(() => contract('F', { pre: 'yes' }, () => 1), PE);
});

test('time: the misuse checks', () => {
  A.throws(() => time_of_date('2026-01-01'), CE);
  A.throws(() => time_of_iso(20260101), CE);
  const t = clock();
  A.throws(() => format_time(t, { locale: 5 }), CE);
  A.throws(() => format_time(t, { zone: 5 }), CE);
  A.throws(() => format_ago(t, t, { colour: 'red' }), PE);
  // Under a second either way is "now"; and the smallest unit is a second.
  A.equal(format_ago(t, t, { locale: 'en' }), 'now');
});

test('elements and components: the misuse checks', () => {
  A.equal(safe_url(5), false);
  A.throws(() => h(Shape, null, 'child'), PE);
  A.throws(() => h(Shape, []), PE);
  A.throws(() => h('div', { [Symbol('x')]: 1 }), PE);
  A.throws(() => h('button', { type: 'image' }), CE);
  A.throws(() => h('div', []), PE);
  A.ok(h(Shape, null), 'no props: an empty record');
  const ok = { props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s, view: () => h('p') };
  A.throws(() => component('9C', ok), PE);
  A.throws(() => component('C', []), PE);
  A.throws(() => component('C', { ...ok, init: 'x' }), PE);
  A.throws(() => component('C', { ...ok, messages: [] }), PE);
  A.throws(() => component('C', { ...ok, messages: { 'not-a-name': null } }), PE);
  A.throws(() => component('C', { ...ok, every: [] }), PE);
  A.throws(() => mount(component('C', ok), {}, {}), PE);
  A.throws(() => mount(component('C', ok), {}, null), PE);
  const Frozen_Only = component('Not_Frozen', { ...ok, view: () => ({ kind: 'element' }) });
  A.throws(() => show(Frozen_Only, {}), PE);
});

test('the last few: images, a range-indexed array\'s message, value: true, the default timers', async () => {
  const { Boolean: B, Float } = await import('../src/index.js');
  A.equal(modular('Nibble', 16).image(15), '15');
  A.equal(real('Half', 0, 0.5).image(0.25), '0.25');
  A.equal(Float.image(1.5), '1.5');
  A.equal(B.image(true), 'true');
  A.ok(B.valid(false) && !B.valid(0));
  const Row = array_type('Row_Of_Three', range('Three', 1, 3), Natural);
  A.throws(() => Row.make([1, -1, 3]), /Row_Of_Three \(2\)/);
  A.equal(h('input', { value: true }).attrs.value, true);
  const Field = component('Field', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s,
    view: () => h('input', { value: true, 'aria-label': 'Field' }),
  });
  A.equal(show(Field, {}).el.find('input').value, '');
  // The browser's own setInterval, here Node's: started, then stopped.
  const Ticking = component('Ticking', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: { Tick: Time }, every: { Tick: 60_000 },
    update: (s) => s, view: () => h('p'),
  });
  const { doc, el } = host();
  const m = mount(Ticking, {}, el, { document: doc });
  m.unmount();   // if the timer were not stopped, this test would never end
});

test('an enumeration\'s image; a real timer, really ticking', async () => {
  A.equal(enumeration('Light', ['Red', 'Green']).image('Green'), 'Green');
  const Fast = component('Fast', {
    props: Nothing, state: record('Fast_State', { N: Natural, At: Time }),
    init: () => Fast.state.make({ N: 0, At: clock() }),
    messages: { Tick: Time }, every: { Tick: 16 },
    update: (s, _n, t) => Fast.state.with(s, { N: s.N + 1, At: t }), view: (_p, s) => h('p', null, String(s.N)),
  });
  const { doc, el } = host();
  const m = mount(Fast, {}, el, { document: doc });
  await new Promise((r) => setTimeout(r, 120));
  m.unmount();
  const n = m.state().N;
  A.ok(n >= 2, `${n} ticks in 120 ms`);
  await new Promise((r) => setTimeout(r, 60));
  A.equal(m.state().N, n, 'stopped');
});
