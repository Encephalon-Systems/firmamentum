import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Constraint_Error, Program_Error, record, range, Natural, Integer, string_type, list_type } from '../src/index.js';
import { h, component, mount, safe_url, url_or_nothing } from '../src/ui.js';
import { Fake_Document, Fake_Element } from './fake_dom.js';

const Text = string_type('Text', { max: 200 });
const Nothing = record('Nothing', {});

function host() {
  const doc = new Fake_Document();
  return { doc, el: doc.createElement('div') };
}

/** Mount with errors collected rather than thrown. */
function show(c, props, errors = []) {
  const { doc, el } = host();
  const m = mount(c, props, el, { document: doc, on_error: (e) => errors.push(e) });
  return { doc, el, m, errors };
}

const Counter = component('Counter', {
  props: record('Counter_Props', { Start: Integer, Limit: { type: Natural, default: 10 } }),
  state: record('Counter_State', { Count: Integer }),
  init: (p) => Counter.state.make({ Count: p.Start }),
  messages: { Increment: null, Set: Integer },
  update(s, name, payload, props) {
    if (name === 'Increment') {
      if (s.Count >= props.Limit) throw new Constraint_Error('at the limit');
      return Counter.state.with(s, { Count: s.Count + 1 });
    }
    return Counter.state.with(s, { Count: payload });
  },
  view: (p, s, send) =>
    h('div', { class: 'counter' },
      h('span', null, 'Count: ', s.Count),
      h('button', { on_click: () => send('Increment') }, '+')),
});

test('elements: only what is declared', () => {
  A.throws(() => h('script'), Program_Error);
  A.throws(() => h('iframe'), Program_Error);
  A.throws(() => h('style'), Program_Error);
  A.throws(() => h('div', { onclick: 'alert(1)' }), Program_Error);
  A.throws(() => h('div', { innerHTML: '<b>' }), Program_Error);
  A.throws(() => h('div', { style: 'color: red' }), Program_Error);
  A.throws(() => h('div', { on_hover: () => {} }), Program_Error);
  A.throws(() => h('div', { on_click: 'x' }), Program_Error);
  A.throws(() => h('div', { title: {} }), Program_Error);
  A.throws(() => h('div', { title: '\ud800' }), Constraint_Error);
  A.throws(() => h('div', null, undefined), Program_Error);
  A.throws(() => h('div', null, { kind: 'fake' }), Program_Error);
  A.throws(() => h('div', null, NaN), Constraint_Error);
  A.throws(() => h('br', null, 'x'), Program_Error);
  A.throws(() => h('div', Object.create({ id: 'x' })), Program_Error);
  A.ok(h('div', { 'data-row': '1', 'aria-label': 'x' }));
  A.throws(() => h('div', { 'data-X': '1' }), Program_Error);
  A.equal(h('button').attrs.type, 'button', 'a button never submits by surprise');
  A.equal(h('a', { href: '/x', target: '_blank' }).attrs.rel, 'noopener noreferrer');
  A.equal(h('a', { href: '/x', target: '_blank', rel: 'me noopener' }).attrs.rel, 'me noopener noreferrer');
  A.ok(Object.isFrozen(h('p', null, 'a')));
});

test('addresses: only where a page may send someone', () => {
  for (const ok of ['https://a.b/', 'http://a', 'mailto:x@y', '/p', 'p?q=a:b', '#t', '', '../x', '//host/p']) {
    A.ok(safe_url(ok), ok);
    A.ok(h('a', { href: ok }));
  }
  for (const bad of ['javascript:alert(1)', 'JavaScript:x', ' javascript:x', 'java\tscript:x', 'java\nscript:x',
    '\x01javascript:x', 'vbscript:x', 'file:///etc/passwd', 'data:text/html,x', 'data:image/svg+xml,x', 'blob:x', 'x:y']) {
    A.equal(safe_url(bad), false, bad);
    A.throws(() => h('a', { href: bad }), Constraint_Error, bad);
  }
  A.ok(h('img', { src: 'data:image/png;base64,AA', alt: '' }));
  A.throws(() => h('a', { href: 'data:image/png;base64,AA' }), Constraint_Error, 'a data: picture only as a picture');
  A.throws(() => h('a', { href: true }), Program_Error);
  A.equal(url_or_nothing('javascript:x'), '');
  A.equal(url_or_nothing('/ok'), '/ok');
});

test('text is text, never markup', () => {
  const Show = component('Show', {
    props: record('Show_Props', { Words: Text }),
    state: Nothing,
    init: () => Nothing.make({}),
    messages: {},
    update: (s) => s,
    view: (p) => h('p', null, p.Words),
  });
  const { el } = show(Show, { Words: '<img src=x onerror=alert(1)>' });
  A.equal(el.html, '<div><p>&lt;img src=x onerror=alert(1)&gt;</p></div>');
  A.equal(el.find('img'), undefined);
});

test('a counter: messages change state, the page follows', () => {
  const { el, m, doc } = show(Counter, { Start: 3 });
  A.equal(el.html, '<div><div class="counter"><span>Count: 3</span><button type="button">+</button></div></div>');
  const before = doc.changes;
  el.find('button').fire('click');
  A.equal(m.state().Count, 4);
  A.equal(el.find('span').html, '<span>Count: 4</span>');
  A.equal(doc.changes - before, 1, 'one text changed, nothing else');
});

test('all or nothing: a failed update leaves state and page alone', () => {
  const { el, m, errors } = show(Counter, { Start: 10 });
  const page = el.html;
  el.find('button').fire('click');
  A.equal(errors.length, 1);
  A.match(errors[0].message, /at the limit/);
  A.equal(m.state().Count, 10);
  A.equal(el.html, page);
});

test('all or nothing: a failing view leaves state and page alone', () => {
  const Wrapper = component('Wrapper', {
    props: Nothing,
    state: record('Wrapper_State', { Link: Text }),
    init: () => Wrapper.state.make({ Link: '/home' }),
    messages: { Go: Text },
    update: (s, _n, link) => Wrapper.state.with(s, { Link: link }),
    view: (_p, s, send) => h('nav', null, h('a', { href: s.Link }, 'go'),
      h('button', { on_click: (e) => send('Go', e.link) }, 'set')),
  });
  const w = show(Wrapper, {});
  const wpage = w.el.html;
  w.el.find('button').fire('click', { link: 'javascript:alert(1)' });
  A.equal(w.errors.length, 1);
  A.ok(w.errors[0] instanceof Constraint_Error);
  A.equal(w.m.state().Link, '/home');
  A.equal(w.el.html, wpage);
  w.el.find('button').fire('click', { link: '/away' });
  A.equal(w.el.find('a').getAttribute('href'), '/away');
});

test('messages are declared, payloads typed', () => {
  const Picky = component('Picky', {
    props: Nothing,
    state: record('Picky_State', { N: Integer }),
    init: () => Picky.state.make({ N: 0 }),
    messages: { Set: range('Small', 0, 9), Reset: null },
    update: (s, name, v) => Picky.state.with(s, { N: name === 'Set' ? v : 0 }),
    view: (_p, s, send) => h('div', null,
      h('button', { on_click: (e) => send(e.name, e.payload) }, String(s.N))),
  });
  const { el, m, errors } = show(Picky, {});
  const b = () => el.find('button');
  b().fire('click', { name: 'Set', payload: 5 });
  A.equal(m.state().N, 5);
  b().fire('click', { name: 'Set', payload: 10 });
  b().fire('click', { name: 'Explode' });
  b().fire('click', { name: 'Reset', payload: 1 });
  b().fire('click', { name: 'toString' });
  A.equal(errors.length, 4);
  A.equal(m.state().N, 5);
});

test('update must return a value of the state type', () => {
  const Sloppy = component('Sloppy', {
    props: Nothing,
    state: record('Sloppy_State', { N: Integer }),
    init: () => Sloppy.state.make({ N: 0 }),
    messages: { Go: null },
    update: (s) => ({ N: s.N + 1 }),   // not made by the type
    view: (_p, s, send) => h('button', { on_click: () => send('Go') }, String(s.N)),
  });
  const { el, m, errors } = show(Sloppy, {});
  el.find('button').fire('click');
  A.equal(errors.length, 1);
  A.equal(m.state().N, 0);
});

test('no message while a view is computed', () => {
  const Rude = component('Rude', {
    props: Nothing,
    state: record('Rude_State', { N: Integer }),
    init: () => Rude.state.make({ N: 0 }),
    messages: { Go: null },
    update: (s) => s,
    view: (_p, _s, send) => (send('Go'), h('p')),
  });
  A.throws(() => show(Rude, {}), Program_Error);
});

test('keyed lists keep their nodes, and their order', () => {
  const Item = record('Item', { Id: Natural, Label: Text });
  const Items = list_type('Items', Item, { max: 100 });
  const List = component('List', {
    props: Nothing,
    state: record('List_State', { Items }),
    init: () => List.state.make({ Items: Object.freeze([1, 2, 3].map((i) => Item.make({ Id: i, Label: `item ${i}` }))) }),
    messages: { Order: Items },
    update: (s, _n, items) => List.state.with(s, { Items: items }),
    view: (_p, s, send) => h('ul', null,
      s.Items.map((it) => h('li', { key: it.Id, on_click: (e) => send('Order', e.items) }, it.Label))),
  });
  const { el, doc } = show(List, {});
  const lis = () => el.find('ul').childNodes;
  const [a, b, c] = lis();
  const reversed = Object.freeze([...[3, 2, 1].map((i) => Item.make({ Id: i, Label: `item ${i}` }))]);
  const before = doc.changes;
  a.fire('click', { items: reversed });
  A.deepEqual(lis(), [c, b, a], 'the same nodes, moved');
  A.ok(doc.changes - before <= 2, `moved with ${doc.changes - before} changes`);
  const fewer = Object.freeze([Item.make({ Id: 2, Label: 'two' })]);
  b.fire('click', { items: fewer });
  A.deepEqual(lis(), [b]);
  A.equal(b.html, '<li>two</li>');
});

test('keys: all or none, never twice', () => {
  const Bad = (children) => component('Bad', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s,
    view: () => h('ul', null, children()),
  });
  A.throws(() => show(Bad(() => [h('li', { key: 1 }), h('li')]), {}), /every child has a key or none/);
  A.throws(() => show(Bad(() => [h('li', { key: 1 }), h('li', { key: 1 })]), {}), /used twice/);
  A.throws(() => h('li', { key: {} }), Program_Error);
});

test('children components keep their own state across a parent change', () => {
  const Parent = component('Parent', {
    props: Nothing,
    state: record('Parent_State', { Title: Text }),
    init: () => Parent.state.make({ Title: 'one' }),
    messages: { Rename: Text },
    update: (s, _n, t) => Parent.state.with(s, { Title: t }),
    view: (_p, s, send) => h('section', null,
      h('h1', { on_click: (e) => send('Rename', e.title) }, s.Title),
      h(Counter, { Start: 0 })),
  });
  const { el, errors } = show(Parent, {});
  el.find('button').fire('click');
  el.find('button').fire('click');
  A.equal(el.find('span').html, '<span>Count: 2</span>');
  el.find('h1').fire('click', { title: 'two' });
  A.equal(errors.length, 0);
  A.equal(el.find('h1').html, '<h1>two</h1>');
  A.equal(el.find('span').html, '<span>Count: 2</span>', 'the counter kept its count');
});

test('props are checked; set_props changes the page', () => {
  A.throws(() => show(Counter, { Start: 'x' }), Constraint_Error);
  A.throws(() => show(Counter, { Start: 1, Extra: 1 }), Constraint_Error);
  const { el, m } = show(Counter, { Start: 0, Limit: 1 });
  el.find('button').fire('click');
  m.set_props({ Start: 0, Limit: 5 });
  A.equal(m.state().Count, 1, 'state is kept across new props');
  A.throws(() => m.set_props({ Start: -1, Limit: -1 }), Constraint_Error);
});

test('fields show the state, not what was typed', () => {
  const Form = component('Form', {
    props: Nothing,
    state: record('Form_State', { Name: Text }),
    init: () => Form.state.make({ Name: 'Ada' }),
    messages: { Typed: Text },
    update: (s, _n, v) => Form.state.with(s, { Name: v.toUpperCase() }),
    view: (_p, s, send) => h('form', null,
      h('label', null, 'Name ', h('input', { value: s.Name, on_input: (e) => send('Typed', e.target.value) }))),
  });
  const { el, m } = show(Form, {});
  const input = el.find('input');
  A.equal(input.value, 'Ada');
  input.value = 'grace';
  input.fire('input');
  A.equal(m.state().Name, 'GRACE');
  A.equal(input.value, 'GRACE');
});

test('a component gone from the page can no longer be sent to', () => {
  let saved;
  const Leaky = component('Leaky', {
    props: Nothing,
    state: record('Leaky_State', { N: Integer }),
    init: () => Leaky.state.make({ N: 0 }),
    messages: { Go: null },
    update: (s) => Leaky.state.with(s, { N: s.N + 1 }),
    view: (_p, s, send) => h('button', { on_click: () => { saved = send; } }, String(s.N)),
  });
  const { el, m } = show(Leaky, {});
  el.find('button').fire('click');
  saved('Go');
  A.equal(m.state().N, 1);
  m.unmount();
  A.equal(el.childNodes.length, 0);
  A.throws(() => saved('Go'), Program_Error);
});

test('components are declared fully', () => {
  const ok = { props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s, view: () => h('p') };
  A.throws(() => component('X', { ...ok, extra: 1 }), Program_Error);
  A.throws(() => component('X', { ...ok, props: Integer }), Program_Error);
  A.throws(() => component('X', { ...ok, messages: { Go: 'x' } }), Program_Error);
  A.throws(() => component('X', { ...ok, view: () => 'text' }) && show(component('Y', { ...ok, view: () => 'text' }), {}), Program_Error);
  A.throws(() => mount({ kind: 'component' }, {}, new Fake_Element(new Fake_Document(), 'div')), Program_Error);
});

test('no message while a view is computed, after the first view too', () => {
  let rude = false;
  const Later = component('Later', {
    props: Nothing,
    state: record('Later_State', { N: Integer }),
    init: () => Later.state.make({ N: 0 }),
    messages: { Go: null },
    update: (s) => Later.state.with(s, { N: s.N + 1 }),
    view: (_p, s, send) => {
      if (rude) send('Go');
      return h('button', { on_click: () => { rude = true; send('Go'); } }, String(s.N));
    },
  });
  const { el, m, errors } = show(Later, {});
  el.find('button').fire('click');
  A.equal(errors.length, 1);
  A.match(errors[0].message, /while a view is computed/);
  A.equal(m.state().N, 0);
});

test('addresses are read as a browser reads them', () => {
  A.ok(safe_url('ht\ttps://a/'), 'a tab inside is ignored');
  A.ok(safe_url(' https://a/ '));
  A.ok(safe_url('\x00\x1fhttps://a/'));
});

test('a loop of messages is stopped, not left to freeze the page', () => {
  let echo;
  const Loop = component('Loop', {
    props: Nothing,
    state: record('Loop_State', { N: Natural }),
    init: () => Loop.state.make({ N: 0 }),
    messages: { Again: null },
    update: (s) => { echo(); return Loop.state.with(s, { N: s.N + 1 }); },
    view: (_p, s, send) => { echo = () => send('Again'); return h('button', { on_click: () => send('Again') }, String(s.N)); },
  });
  const { el, errors } = show(Loop, {});
  el.find('button').fire('click');
  A.equal(errors.length, 1);
  A.match(errors[0].message, /a loop\?/);
});
