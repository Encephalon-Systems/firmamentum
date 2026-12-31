// Random, hostile input, from a seed so that any failure can be replayed:
//   FUZZ_SEED=123 FUZZ_RUNS=20000 node --test tests/fuzz.test.js
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, record, Natural, string_type, list_type, enumeration, Boolean,
} from '../src/index.js';
import { h, component, mount, safe_url } from '../src/ui.js';
import { Fake_Document, Fake_Element } from './fake_dom.js';

const SEED = Number(process.env.FUZZ_SEED ?? 20261231);
const RUNS = Number(process.env.FUZZ_RUNS ?? 4000);

function rng(seed) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

/** What is allowed to come out of a refusal. */
function refused(e) {
  return e instanceof Constraint_Error || e instanceof Program_Error;
}

// ----------------------------------------------------------- addresses

const SCHEMES = ['javascript', 'JaVaScRiPt', 'vbscript', 'data', 'file', 'blob', 'http', 'https', 'mailto', 'ftp',
  'ws', 'about', 'chrome', 'view-source', 'jar', 'x', ''];
const NOISE = ['\t', '\n', '\r', '\x00', '\x01', '\x1f', ' ', '\x7f', '\u00a0', '\u200b', '\ufeff', '%0a', '%09',
  '&#x6a;', '&colon;', ':', '/', '\\', '?', '#', '.', '@', '%', 'é'];
const BODIES = ['alert(1)', '//evil.example/x', 'text/html,<script>x</script>', 'image/png;base64,AA', 'image/svg+xml,<svg>',
  'x@y.z', '/etc/passwd', 'a', '', '//host', '%61lert(1)', 'image/gif,AA', 'IMAGE/PNG;base64,AA'];

function hostile_url(r) {
  let s = r.pick(SCHEMES) + (r.chance(0.85) ? ':' : '') + r.pick(BODIES);
  if (r.chance(0.3)) s = r.pick(['/', './', '../', '#', '?q=', '//']) + s;
  const insertions = r.int(4);
  for (let i = 0; i < insertions; i++) {
    const at = r.int(s.length + 1);
    s = s.slice(0, at) + r.pick(NOISE) + s.slice(at);
  }
  return s;
}

/**
 * Where a browser would really go: Node's WHATWG URL parser, the standard
 * browsers follow, against a page on https. Firmamentum's own code is not
 * the judge of itself.
 */
function goes_somewhere_safe(url, picture) {
  let u;
  try {
    u = new URL(url, 'https://page.example/dir/');
  } catch {
    return true;   // a browser does not follow an address it cannot parse
  }
  if (['http:', 'https:', 'mailto:'].includes(u.protocol)) return true;
  return picture && u.protocol === 'data:' && /^image\/(png|gif|jpeg|webp)[;,]/i.test(u.pathname);
}

test(`addresses: ${RUNS} hostile ones, judged by the URL standard`, () => {
  const r = rng(SEED);
  let accepted = 0;
  let refused_safe = 0;
  for (let i = 0; i < RUNS; i++) {
    const url = hostile_url(r);
    const picture = r.chance(0.3);
    const ours = safe_url(url, picture);
    const theirs = goes_somewhere_safe(url, picture);
    if (ours) {
      accepted++;
      A.ok(theirs, `accepted ${JSON.stringify(url)} (picture ${picture}), which a browser would follow to an unsafe scheme`);
    } else if (theirs) {
      refused_safe++;
    }
    // h agrees with safe_url.
    const tag = picture ? 'img' : 'a';
    const attr = picture ? 'src' : 'href';
    let made = true;
    try {
      h(tag, { [attr]: url });
    } catch (e) {
      A.ok(e instanceof Constraint_Error, String(e));
      made = false;
    }
    A.equal(made, ours, JSON.stringify(url));
  }
  A.ok(accepted > RUNS / 20, `only ${accepted} accepted: the generator is too hostile to test anything`);
  // Refusing a safe address is a nuisance, not a hole; report it.
  console.log(`  addresses: ${accepted} accepted, ${refused_safe} safe ones refused, ${RUNS} in all`);
});

// ------------------------------------------------------------ elements

const TAG_POOL = ['div', 'p', 'a', 'img', 'button', 'input', 'form', 'ul', 'li', 'span', 'textarea', 'br', 'select',
  'script', 'SCRIPT', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'svg', 'math', 'template',
  'frame', 'noscript', 'Div', 'x', '', 'div ', '__proto__', 'constructor'];
const ATTR_POOL = ['id', 'class', 'title', 'href', 'src', 'alt', 'type', 'value', 'target', 'rel', 'data-x', 'aria-label',
  'onclick', 'onerror', 'ONCLICK', 'style', 'srcdoc', 'formaction', 'action', 'xlink:href', 'srcset', 'poster',
  'background', 'innerHTML', '__proto__', 'constructor', 'data-', 'aria-', 'on_click', 'on_hover', 'key', 'is'];
const DANGEROUS_TAGS = new Set(['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta', 'base', 'svg', 'math',
  'template', 'frame', 'frameset', 'noscript']);
const DANGEROUS_ATTRS = new Set(['style', 'srcdoc', 'formaction', 'action', 'xlink:href', 'srcset', 'poster',
  'background', 'innerhtml', 'is']);

function hostile_value(r, name) {
  switch (r.int(8)) {
    case 0: return hostile_url(r);
    case 1: return r.int(1000) - 500;
    case 2: return r.chance(0.5);
    case 3: return r.pick([NaN, Infinity, -0, undefined, null, {}, [], () => 1, Symbol('s'), 1n]);
    case 4: return '\ud800';
    case 5: return name === 'target' ? r.pick(['_blank', '_self', 'x', '_BLANK']) : 'plain';
    default: return r.pick(['a', '<b>', '"', "'", '`', '&amp;', 'javascript:x']);
  }
}

test(`elements: ${RUNS} hostile ones, never anything that runs`, () => {
  const r = rng(SEED + 1);
  let made = 0;
  for (let i = 0; i < RUNS; i++) {
    const tag = r.pick(TAG_POOL);
    const attrs = {};
    for (let k = r.int(4); k > 0; k--) {
      const name = r.pick(ATTR_POOL);
      Object.defineProperty(attrs, name, { value: name.startsWith('on_') ? (r.chance(0.8) ? () => {} : 'x') : hostile_value(r, name), enumerable: true, writable: true, configurable: true });
    }
    let v;
    try {
      v = h(tag, attrs, r.chance(0.5) ? 'text' : null);
    } catch (e) {
      A.ok(refused(e), `${tag} ${Object.keys(attrs)}: ${e}`);
      continue;
    }
    made++;
    A.ok(!DANGEROUS_TAGS.has(v.tag.toLowerCase()), v.tag);
    for (const [name, value] of Object.entries(v.attrs)) {
      A.ok(!name.toLowerCase().startsWith('on'), name);
      A.ok(!DANGEROUS_ATTRS.has(name.toLowerCase()), name);
      if (['href', 'src', 'cite'].includes(name)) {
        A.ok(goes_somewhere_safe(value, v.tag === 'img' && name === 'src'), `${v.tag} ${name}=${JSON.stringify(value)}`);
      }
      A.ok(typeof value === 'string' || typeof value === 'boolean');
    }
    for (const f of Object.values(v.events)) A.equal(typeof f, 'function');
    if ('target' in v.attrs) A.match(String(v.attrs.rel), /noopener/);
  }
  A.ok(made > RUNS / 10, `only ${made} made`);
});

// -------------------------------------------- updates against a redraw

const Label = string_type('Label', { max: 12 });
const Item = record('Item', { Id: Natural, Label, Link: Label, Done: Boolean });
const Items = list_type('Items', Item, { max: 12 });
const Op = enumeration('Op', ['Insert', 'Remove', 'Move', 'Relabel', 'Relink', 'Toggle', 'Shuffle', 'Clear']);
const Order = record('Order', { Op, At: Natural, To: Natural, Text: Label });
const State = record('Board_State', { Items, Next: Natural, Title: Label }, {
  invariant: (s) => new Set(s.Items.map((i) => i.Id)).size === s.Items.length && s.Items.every((i) => i.Id < s.Next),
});

function apply(s, o) {
  const n = s.Items.length;
  const at = n ? o.At % n : 0;
  switch (o.Op) {
    case 'Insert': {
      const item = Item.make({ Id: s.Next, Label: o.Text, Link: o.Text, Done: false });
      return State.with(s, { Items: Items.make([...s.Items.slice(0, o.At % (n + 1)), item, ...s.Items.slice(o.At % (n + 1))]), Next: s.Next + 1 });
    }
    case 'Remove': return n ? State.with(s, { Items: Items.remove_at(s.Items, at) }) : s;
    case 'Move': {
      if (!n) return s;
      const l = [...s.Items];
      const [x] = l.splice(at, 1);
      l.splice(o.To % n, 0, x);
      return State.with(s, { Items: Items.make(l) });
    }
    case 'Relabel': return n ? State.with(s, { Items: Items.replace_at(s.Items, at, Item.with(s.Items[at], { Label: o.Text })) }) : State.with(s, { Title: o.Text });
    case 'Relink': return n ? State.with(s, { Items: Items.replace_at(s.Items, at, Item.with(s.Items[at], { Link: o.Text })) }) : s;
    case 'Toggle': return n ? State.with(s, { Items: Items.replace_at(s.Items, at, Item.with(s.Items[at], { Done: !s.Items[at].Done })) }) : s;
    case 'Shuffle': return State.with(s, { Items: Items.make([...s.Items].reverse()) });
    default: return State.with(s, { Items: Items.empty });
  }
}

let last_send;
const Board = component('Board', {
  props: record('Board_Props', { Start: State }),
  state: State,
  init: (p) => p.Start,
  messages: { Do: Order },
  update: (s, _n, o) => apply(s, o),
  view: (_p, s, send) => {
    last_send = send;
    return h('section', { title: s.Title },
      h('h2', null, s.Title),
      s.Items.length === 0 ? h('p', null, 'empty') : null,
      h('ul', null, s.Items.map((i) =>
        h('li', { key: i.Id, class: i.Done ? 'done' : false },
          h('input', { type: 'checkbox', checked: i.Done }),
          h('a', { href: i.Link }, i.Label),
          i.Done ? h('em', null, 'done') : '',
          h(Badge, { N: i.Id })))));
  },
});

const Badge = component('Badge', {
  props: record('Badge_Props', { N: Natural }),
  state: record('Badge_State', { Seen: Natural }),
  init: () => Badge.state.make({ Seen: 0 }),
  messages: {},
  update: (s) => s,
  view: (p) => (p.N % 2 ? h('b', null, String(p.N)) : h('i', null, String(p.N))),
});

function fresh_html(state) {
  const doc = new Fake_Document();
  const el = doc.createElement('div');
  mount(Board, { Start: state }, el, { document: doc });
  return el.html;
}

test(`updates: ${Math.ceil(RUNS / 10)} random sessions, each page the same as one drawn afresh`, () => {
  const r = rng(SEED + 2);
  const TEXTS = ['a', 'b', 'two words', '<i>', 'https://x.y', 'javascript:1', '/rel', 'é', '', 'mailto:a@b', 'x:y', '#'];
  let refusals = 0;
  let steps = 0;
  for (let session = 0; session < Math.ceil(RUNS / 10); session++) {
    const doc = new Fake_Document();
    const el = doc.createElement('div');
    const errors = [];
    const start = State.make({ Items: Items.empty, Next: 0, Title: 'Board' });
    const m = mount(Board, { Start: start }, el, { document: doc, on_error: (e) => errors.push(e) });
    const send = last_send;   // this session's own: a fresh drawing sets last_send to its own
    for (let step = r.int(40); step > 0; step--) {
      steps++;
      const before_html = el.html;
      const before_state = m.state();
      const nodes = new Map([...el.find('ul').childNodes].map((li, i) => [before_state.Items[i].Id, li]));
      const order = Order.make({ Op: r.pick(Op.literals), At: r.int(20), To: r.int(20), Text: r.pick(TEXTS) });
      const had = errors.length;
      send('Do', order);
      if (errors.length > had) {
        refusals++;
        const e = errors[errors.length - 1];
        A.ok(refused(e), String(e));
        A.equal(m.state(), before_state, 'a refused message changed the state');
        A.equal(el.html, before_html, 'a refused message changed the page');
        continue;
      }
      const s = m.state();
      A.ok(State.valid(s));
      A.equal(el.html, fresh_html(s), `session ${session}: the page differs from a fresh drawing after ${order.Op}`);
      // An item still there is still the same node.
      [...el.find('ul').childNodes].forEach((li, i) => {
        const old = nodes.get(s.Items[i].Id);
        if (old) A.equal(li, old, `item ${s.Items[i].Id} was redrawn rather than kept`);
      });
    }
  }
  A.ok(refusals > 0, 'no message was ever refused: the hostile links never reached the page');
  console.log(`  updates: ${steps} steps, ${refusals} refused`);
});

test('the fake DOM is only for these tests', () => {
  A.ok(new Fake_Element(new Fake_Document(), 'div'));
});
