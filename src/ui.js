// @ts-check
// Firmamentum's user interface: components with typed props and state,
// drawn into the page from a tree of elements, never from HTML text.
//
// The rules, in Ada's spirit:
//
// * What exists is declared. Only the tags, attributes and events in the
//   tables below can be written; there is no script, iframe, style element,
//   inline handler string or innerHTML to reach for. Text is always a text
//   node, so nothing a user types becomes markup.
// * Links go only where a page may safely send someone: http, https,
//   mailto, or an address relative to the page (and, for a picture, a
//   data: PNG, GIF, JPEG or WebP).
// * A component's props and state are records (records.js). State changes
//   only by a declared message, whose payload has a declared type, through
//   the component's update function.
// * All or nothing: after a message, the new state is checked and every
//   view it affects is computed and checked before the page is touched. If
//   anything fails, the state and the page stay as they were, and the
//   error goes to on_error.
// * One thing at a time: a message sent while a view is being computed is
//   Program_Error; one sent while the page is being changed waits its turn.

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { is_type } from './brand.js';
import { Time, Interval, clock } from './time.js';

// --------------------------------------------------------------- the tables

const TAGS = new Set([
  'a', 'abbr', 'article', 'aside', 'b', 'blockquote', 'br', 'button', 'caption', 'code', 'col', 'colgroup',
  'dd', 'del', 'details', 'dfn', 'div', 'dl', 'dt', 'em', 'fieldset', 'figcaption', 'figure', 'footer',
  'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'i', 'img', 'input', 'ins', 'kbd', 'label',
  'legend', 'li', 'main', 'mark', 'meter', 'nav', 'ol', 'optgroup', 'option', 'output', 'p', 'pre',
  'progress', 'q', 's', 'samp', 'section', 'select', 'small', 'span', 'strong', 'sub', 'summary', 'sup',
  'table', 'tbody', 'td', 'textarea', 'tfoot', 'th', 'thead', 'time', 'tr', 'u', 'ul', 'var', 'wbr',
]);

// Elements that hold no children.
const EMPTY = new Set(['br', 'col', 'hr', 'img', 'input', 'wbr']);

const ATTRIBUTES = new Set([
  'id', 'class', 'title', 'lang', 'dir', 'hidden', 'tabindex', 'role', 'accesskey', 'translate',
  'href', 'rel', 'target', 'download', 'hreflang',
  'src', 'alt', 'width', 'height', 'loading', 'decoding',
  'type', 'name', 'value', 'checked', 'disabled', 'placeholder', 'for', 'readonly', 'required', 'multiple',
  'selected', 'min', 'max', 'step', 'minlength', 'maxlength', 'pattern', 'size', 'rows', 'cols', 'wrap',
  'autocomplete', 'autofocus', 'spellcheck', 'inputmode', 'enterkeyhint', 'label', 'list', 'form',
  'colspan', 'rowspan', 'headers', 'scope', 'span', 'start', 'reversed', 'datetime', 'cite', 'open',
  'low', 'high', 'optimum', 'novalidate', 'method',
]);

// Attributes whose value is an address.
const URL_ATTRIBUTES = new Set(['href', 'src', 'cite']);

// Attributes kept as live properties, so that the page shows the state
// and not what the user last typed (a controlled field).
const PROPERTIES = new Set(['value', 'checked', 'selected']);

const EVENTS = new Set([
  'click', 'dblclick', 'contextmenu', 'input', 'change', 'submit', 'reset', 'keydown', 'keyup', 'focus',
  'blur', 'focusin', 'focusout', 'pointerdown', 'pointerup', 'pointermove', 'pointerenter', 'pointerleave',
  'wheel', 'scroll', 'toggle', 'dragstart', 'dragover', 'drop', 'dragend',
]);

const BUTTON_TYPES = new Set(['button', 'submit', 'reset']);

// ------------------------------------------------------------------ addresses

/**
 * Whether Url is an address a page may link to: http, https, mailto, or
 * relative; with Picture, also a data: PNG, GIF, JPEG or WebP. Read as a
 * browser reads it: tabs and line breaks anywhere, and control characters
 * and spaces at either end, are ignored.
 * @param {string} url
 * @param {boolean} [picture]
 */
export function safe_url(url, picture = false) {
  if (typeof url !== 'string') return false;
  const u = url.replace(/[\t\n\r]/g, '').replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
  const scheme = /^([A-Za-z][A-Za-z0-9+.-]*):/.exec(u);
  if (!scheme) {
    // Relative: but "\\host" and "//host" leave the site only as a link
    // elsewhere would, which is allowed; a colon before any / ? # is not.
    return !/^[^/?#]*:/.test(u);
  }
  const s = scheme[1].toLowerCase();
  if (s === 'http' || s === 'https' || s === 'mailto') return true;
  return picture && s === 'data' && /^data:image\/(png|gif|jpeg|webp)[;,]/i.test(u);
}

/**
 * Url when safe_url says so, else "": for addresses that come from users,
 * where a bad one should lead nowhere rather than stop the page.
 * @param {string} url
 * @param {boolean} [picture]
 */
export function url_or_nothing(url, picture = false) {
  return safe_url(url, picture) ? url : '';
}

// ---------------------------------------------------------------- the tree

const ELEMENT = Symbol('element');
const TEXT = Symbol('text');
const COMPONENT = Symbol('component');

/** @param {any} v */
function is_plain(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * The children as nodes: lists flattened, strings and numbers as text,
 * null and false left out (for a part shown only sometimes). Anything
 * else, undefined included, is a mistake.
 * @param {any[]} given
 * @param {string} where
 * @param {any[]} out
 */
function flatten(given, where, out) {
  for (const c of given) {
    if (c === null || c === false) continue;
    if (Array.isArray(c)) flatten(c, where, out);
    else if (typeof c === 'string') out.push(Object.freeze({ kind: TEXT, text: c }));
    else if (typeof c === 'number') {
      if (!Number.isFinite(c)) throw new Constraint_Error(`${where}: ${c} is not a number to show`);
      out.push(Object.freeze({ kind: TEXT, text: String(c) }));
    } else if (c !== null && typeof c === 'object' && (c.kind === ELEMENT || c.kind === COMPONENT) && Object.isFrozen(c)) {
      out.push(c);
    } else {
      throw new Program_Error(`${where}: ${shown(c)} is not something to show`);
    }
  }
  return out;
}

/**
 * An element: h('p', { class: 'note' }, 'Some ', h('em', null, 'text')).
 * Attributes are strings, finite numbers or booleans (true writes the
 * attribute, false leaves it out); on_<event> is a handler; key names an
 * element among its siblings. A component is placed the same way:
 * h(Counter, { Start: 0 }).
 * @param {string | any} tag
 * @param {Record<string, any> | null} [attributes]
 * @param {...any} children
 */
export function h(tag, attributes = null, ...children) {
  if (tag !== null && typeof tag === 'object' && tag.kind === 'component' && COMPONENTS.has(tag)) {
    if (children.length > 0) throw new Program_Error(`${tag.name}: a component takes props, not children`);
    const given = attributes ?? {};
    if (!is_plain(given)) throw new Program_Error(`${tag.name}: the props must be a plain object`);
    const { key, ...props } = given;
    check_key(key, tag.name);
    return Object.freeze({ kind: COMPONENT, component: tag, props: tag.props.make(props), key });
  }
  if (typeof tag !== 'string' || !TAGS.has(tag)) throw new Program_Error(`<${shown(tag)}> is not an element Firmamentum writes`);
  const given = attributes ?? {};
  if (!is_plain(given)) throw new Program_Error(`<${tag}>: the attributes must be a plain object`);
  /** @type {Record<string, string | boolean>} */
  const attrs = Object.create(null);
  /** @type {Record<string, Function>} */
  const events = Object.create(null);
  let key;
  for (const name of Reflect.ownKeys(given)) {
    if (typeof name !== 'string') throw new Program_Error(`<${tag}>: an attribute must be named by a string`);
    const v = given[name];
    if (name === 'key') {
      check_key(v, `<${tag}>`);
      key = v;
    } else if (name.startsWith('on_')) {
      const ev = name.slice(3);
      if (!EVENTS.has(ev)) throw new Program_Error(`<${tag}>: no event ${ev}`);
      if (typeof v !== 'function') throw new Program_Error(`<${tag}>: ${name} must be a function`);
      events[ev] = v;
    } else {
      attrs[name] = attribute_value(tag, name, v);
    }
  }
  if (attrs.target !== undefined) {
    // A page opened in a new tab must not reach back to this one.
    const rel = typeof attrs.rel === 'string' ? attrs.rel.split(/\s+/) : [];
    for (const r of ['noopener', 'noreferrer']) if (!rel.includes(r)) rel.push(r);
    attrs.rel = rel.filter(Boolean).join(' ');
  }
  if (tag === 'button' && attrs.type === undefined) attrs.type = 'button';   // never a submit by surprise
  if (tag === 'button' && !BUTTON_TYPES.has(String(attrs.type))) throw new Constraint_Error(`<button>: no type ${shown(attrs.type)}`);
  const kids = flatten(children, `<${tag}>`, []);
  if (EMPTY.has(tag) && kids.length > 0) throw new Program_Error(`<${tag}> holds no children`);
  if (tag === 'textarea' && kids.length > 0) throw new Program_Error('<textarea>: give its text as value');
  return Object.freeze({
    kind: ELEMENT, tag, attrs: Object.freeze(attrs), events: Object.freeze(events), key, children: Object.freeze(kids),
  });
}

/** @param {any} key @param {string} where */
function check_key(key, where) {
  if (key === undefined) return;
  if (!(typeof key === 'string' || (typeof key === 'number' && Number.isFinite(key)))) {
    throw new Program_Error(`${where}: a key must be a string or a finite number, not ${shown(key)}`);
  }
}

/**
 * @param {string} tag
 * @param {string} name
 * @param {any} v
 * @returns {string | boolean}
 */
function attribute_value(tag, name, v) {
  if (!(ATTRIBUTES.has(name) || /^data-[a-z][a-z0-9-]*$/.test(name) || /^aria-[a-z]+$/.test(name))) {
    throw new Program_Error(`<${tag}>: no attribute ${name}`);
  }
  let s;
  if (typeof v === 'boolean') {
    if (URL_ATTRIBUTES.has(name)) throw new Program_Error(`<${tag}>: ${name} must be an address`);
    return v;
  } else if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Constraint_Error(`<${tag}>: ${name} is ${v}`);
    s = String(v);
  } else if (typeof v === 'string') {
    if (!v.isWellFormed()) throw new Constraint_Error(`<${tag}>: ${name} is not well-formed Unicode`);
    s = v;
  } else {
    throw new Program_Error(`<${tag}>: ${name} is ${shown(v)}, not a string, number or boolean`);
  }
  if (URL_ATTRIBUTES.has(name) && !safe_url(s, tag === 'img' && name === 'src')) {
    throw new Constraint_Error(`<${tag}>: ${name} ${shown(s)} is not an address a page may use`);
  }
  if (name === 'target' && !/^_(blank|self|parent|top)$/.test(s)) throw new Constraint_Error(`<${tag}>: no target ${shown(s)}`);
  return s;
}

// ------------------------------------------------------------- components

/** @type {WeakSet<object>} */
const COMPONENTS = new WeakSet();

/**
 * A component. Spec:
 *   props     a record type: what the component is given
 *   state     a record type: what it keeps
 *   init      (props) => state, when it is first shown
 *   messages  { Name: payload type, or null for none }: what can change it
 *   update    (state, name, payload, props) => the new state
 *   view      (props, state, send) => one element or component
 *   every     optional: { Name: milliseconds }, a message sent that often
 *             while the component is on the page, its payload the Time
 *             (if its type is Time) or none. The timer starts when the
 *             component is shown and always stops when it goes.
 * send (name, payload) is how a handler asks for a change.
 * @param {string} name
 * @param {{ props: any, state: any, init: Function, messages: Record<string, any>,
 *           update: Function, view: Function, every?: Record<string, number> }} spec
 */
export function component(name, spec) {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) throw new Program_Error(`a component's name must be an Ada identifier`);
  if (!is_plain(spec)) throw new Program_Error(`${name}: the spec must be a plain object`);
  for (const k of Object.keys(spec)) {
    if (!['props', 'state', 'init', 'messages', 'update', 'view', 'every'].includes(k)) throw new Program_Error(`${name}: no part ${k}`);
  }
  for (const k of ['props', 'state']) {
    if (!is_type(spec[k]) || spec[k].kind !== 'record') throw new Program_Error(`${name}: ${k} must be a record type`);
  }
  for (const k of ['init', 'update', 'view']) {
    if (typeof spec[k] !== 'function') throw new Program_Error(`${name}: ${k} must be a function`);
  }
  if (!is_plain(spec.messages)) throw new Program_Error(`${name}: messages must be a plain object`);
  for (const [m, t] of Object.entries(spec.messages)) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(m)) throw new Program_Error(`${name}: ${m} is not a message name`);
    if (t !== null && !is_type(t)) throw new Program_Error(`${name}.${m}: the payload must be a type or null`);
  }
  const every = spec.every ?? {};
  if (!is_plain(every)) throw new Program_Error(`${name}: every must be a plain object`);
  for (const [m, ms] of Object.entries(every)) {
    if (!Object.hasOwn(spec.messages, m)) throw new Program_Error(`${name}: every names ${m}, which is not a message`);
    const t = spec.messages[m];
    if (t !== null && t !== Time) throw new Program_Error(`${name}.${m}: a timed message carries the Time or nothing`);
    if (!Interval.valid(ms)) throw new Program_Error(`${name}.${m}: every ${shown(ms)} ms: an interval is a whole number from 16 ms`);
  }
  const c = Object.freeze({
    kind: 'component', name, props: spec.props, state: spec.state, init: spec.init,
    messages: Object.freeze({ ...spec.messages }), update: spec.update, view: spec.view,
    every: Object.freeze({ ...every }),
  });
  COMPONENTS.add(c);
  return c;
}

// ------------------------------------------------------------- resolving
//
// Resolving pairs a new tree with what is on the page, calls every view and
// checks everything, without touching the page; committing then changes the
// page to match, and cannot fail on anything resolving checked.

/**
 * @typedef {{ kind: symbol, node?: any, tag?: string, attrs?: any, events?: any, key?: any,
 *             children?: Instance[], handlers?: Map<string, Function>, listeners?: Map<string, Function>,
 *             text?: string, component?: any, props?: any, state?: any, child?: Instance,
 *             runtime?: Runtime, alive?: boolean }} Instance
 * @typedef {{ kind: symbol, old: Instance | null, vnode: any, children?: Plan[], child?: Plan,
 *             state?: any, fresh?: any }} Plan
 */

/** Whether an old instance can become the new node. @param {Instance | null} old @param {any} v */
function same_kind(old, v) {
  if (!old || old.kind !== v.kind) return false;
  if (v.kind === ELEMENT) return old.tag === v.tag && old.key === v.key;
  if (v.kind === COMPONENT) return old.component === v.component && old.key === v.key;
  return true;
}

/**
 * @param {Instance | null} old
 * @param {any} v
 * @param {Runtime} rt
 * @param {number} depth
 * @returns {Plan}
 */
function resolve(old, v, rt, depth) {
  if (depth > 1000) throw new Program_Error('the tree is more than 1000 deep: a component that shows itself?');
  const o = same_kind(old, v) ? old : null;
  if (v.kind === TEXT) return { kind: TEXT, old: o, vnode: v };
  if (v.kind === COMPONENT) {
    const c = v.component;
    // A new component's instance exists from its first view, so that its
    // handlers hold its own send; it goes live only when committed.
    /** @type {any} */
    const inst = o ?? { kind: COMPONENT, component: c, key: v.key, runtime: rt, alive: false, child: null };
    if (!o) inst.send = make_send(inst);
    const state = o ? o.state : c.state.check(c.init(v.props));
    const root = render_view(c, v.props, state, inst.send, rt);
    return { kind: COMPONENT, old: o, fresh: o ? null : inst, vnode: v, state, child: resolve(o ? /** @type {Instance} */ (o.child) : null, root, rt, depth + 1) };
  }
  return { kind: ELEMENT, old: o, vnode: v, children: pair_children(o ? /** @type {Instance[]} */ (o.children) : [], v.children, rt, depth, v.tag) };
}

/**
 * @param {any} c
 * @param {any} props
 * @param {any} state
 * @param {Function} send
 * @param {Runtime} rt
 */
function render_view(c, props, state, send, rt) {
  rt.viewing++;
  let root;
  try {
    root = c.view(props, state, send);
  } finally {
    rt.viewing--;
  }
  if (root === null || typeof root !== 'object' || !(root.kind === ELEMENT || root.kind === COMPONENT) || !Object.isFrozen(root)) {
    throw new Program_Error(`${c.name}: view must return one element or component, not ${shown(root)}`);
  }
  return root;
}

/**
 * @param {Instance[]} olds
 * @param {any[]} news
 * @param {Runtime} rt
 * @param {number} depth
 * @param {string} tag
 * @returns {Plan[]}
 */
function pair_children(olds, news, rt, depth, tag) {
  const keyed = news.filter((n) => n.kind !== TEXT && n.key !== undefined).length;
  if (keyed === 0) {
    return news.map((n, i) => resolve(i < olds.length ? olds[i] : null, n, rt, depth + 1));
  }
  if (keyed !== news.length) throw new Program_Error(`<${tag}>: either every child has a key or none does`);
  const seen = new Set();
  for (const n of news) {
    if (seen.has(n.key)) throw new Program_Error(`<${tag}>: the key ${shown(n.key)} is used twice`);
    seen.add(n.key);
  }
  /** @type {Map<any, Instance>} */
  const by_key = new Map();
  for (const o of olds) if (o.key !== undefined) by_key.set(o.key, o);
  return news.map((n) => resolve(by_key.get(n.key) ?? null, n, rt, depth + 1));
}

// --------------------------------------------------------------- committing

/**
 * The instance for Plan, made or changed to match it.
 * @param {Plan} p
 * @param {Runtime} rt
 * @returns {Instance}
 */
function commit(p, rt) {
  const doc = rt.document;
  if (p.kind === TEXT) {
    if (p.old) {
      if (p.old.text !== p.vnode.text) {
        p.old.node.data = p.vnode.text;
        p.old.text = p.vnode.text;
      }
      return p.old;
    }
    return { kind: TEXT, node: doc.createTextNode(p.vnode.text), text: p.vnode.text };
  }
  if (p.kind === COMPONENT) {
    /** @type {any} */
    const inst = p.old ?? p.fresh;
    if (!p.old) start_timers(inst, rt);
    inst.alive = true;
    inst.props = p.vnode.props;
    inst.state = p.state;
    const before = inst.child;
    inst.child = commit(/** @type {Plan} */ (p.child), rt);
    if (before && before !== inst.child) retire(before);
    inst.node = inst.child.node;
    return inst;
  }
  const v = p.vnode;
  /** @type {Instance} */
  const inst = p.old ?? {
    kind: ELEMENT, tag: v.tag, key: v.key, node: doc.createElement(v.tag), attrs: Object.create(null),
    events: Object.create(null), children: [], handlers: new Map(), listeners: new Map(),
  };
  set_attributes(inst, v.attrs);
  set_events(inst, v.events, rt);
  const olds = /** @type {Instance[]} */ (inst.children);
  const kids = /** @type {Plan[]} */ (p.children).map((c) => commit(c, rt));
  const kept = new Set(kids);
  for (const o of olds) {
    if (!kept.has(o)) {
      if (o.node.parentNode === inst.node) inst.node.removeChild(o.node);
      retire(o);
    }
  }
  // In order, from the last: each before the one after it.
  let next = null;
  for (let i = kids.length - 1; i >= 0; i--) {
    const n = kids[i].node;
    if (n.parentNode !== inst.node || n.nextSibling !== next) inst.node.insertBefore(n, next);
    next = n;
  }
  inst.children = kids;
  if (PROPERTIES_OF(v.tag)) set_properties(inst, v.attrs);
  return inst;
}

/** @param {string} tag */
function PROPERTIES_OF(tag) {
  return tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option';
}

/**
 * @param {Instance} inst
 * @param {Record<string, string | boolean>} attrs
 */
function set_attributes(inst, attrs) {
  const node = inst.node;
  const old = inst.attrs;
  for (const name of Object.keys(old)) {
    if (!(name in attrs) || attrs[name] === false) node.removeAttribute(name);
  }
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false) continue;
    const s = value === true ? '' : value;
    if (old[name] !== value) node.setAttribute(name, s);
  }
  inst.attrs = attrs;
}

/**
 * The live value of a field is the state's, whatever was typed since.
 * @param {Instance} inst
 * @param {Record<string, string | boolean>} attrs
 */
function set_properties(inst, attrs) {
  for (const name of PROPERTIES) {
    if (!(name in attrs)) continue;
    const want = name === 'value' ? String(attrs[name] === true ? '' : attrs[name]) : attrs[name] === true || attrs[name] === '';
    if (inst.node[name] !== want) inst.node[name] = want;
  }
}

/**
 * One listener per event name, calling whichever handler the latest view
 * gave; so handlers change without listeners coming and going.
 * @param {Instance} inst
 * @param {Record<string, Function>} events
 * @param {Runtime} rt
 */
function set_events(inst, events, rt) {
  const handlers = /** @type {Map<string, Function>} */ (inst.handlers);
  const listeners = /** @type {Map<string, Function>} */ (inst.listeners);
  for (const ev of [...listeners.keys()]) {
    if (!(ev in events)) {
      inst.node.removeEventListener(ev, listeners.get(ev));
      listeners.delete(ev);
      handlers.delete(ev);
    }
  }
  for (const [ev, f] of Object.entries(events)) {
    handlers.set(ev, f);
    if (!listeners.has(ev)) {
      /** @param {any} event */
      const listener = (event) => {
        const handler = handlers.get(ev);
        if (!handler) return;
        rt.guard(() => handler(event));
      };
      listeners.set(ev, listener);
      inst.node.addEventListener(ev, listener);
    }
  }
}

/**
 * A component's timers, from when it is shown. Each tick is a message like
 * any other: checked, all or nothing, its error to on_error.
 * @param {any} inst
 * @param {Runtime} rt
 */
function start_timers(inst, rt) {
  const c = inst.component;
  inst.timers = [];
  for (const [m, ms] of Object.entries(c.every)) {
    const tick = () => {
      if (!inst.alive) return;
      rt.guard(() => inst.send(m, c.messages[m] === Time ? clock(rt.timers.now) : undefined));
    };
    inst.timers.push(rt.timers.set_interval(tick, ms));
  }
}

/** A node gone from the page: its components can no longer be sent to, and their timers stop. @param {Instance} inst */
function retire(inst) {
  if (inst.kind === COMPONENT) {
    const any = /** @type {any} */ (inst);
    if (inst.alive && any.timers) {
      for (const id of any.timers) any.runtime.timers.clear_interval(id);
      any.timers = [];
    }
    inst.alive = false;
    if (inst.child) retire(inst.child);
  } else if (inst.kind === ELEMENT) {
    for (const c of /** @type {Instance[]} */ (inst.children)) retire(c);
  }
}

// ---------------------------------------------------------------- messages

/** @param {any} inst */
function make_send(inst) {
  const c = inst.component;
  /**
   * @param {string} name
   * @param {any} [payload]
   */
  const send = (name, payload) => {
    if (typeof name !== 'string' || !Object.hasOwn(c.messages, name)) throw new Program_Error(`${c.name}: no message ${shown(name)}`);
    const t = c.messages[name];
    if (t === null) {
      if (payload !== undefined) throw new Program_Error(`${c.name}.${name} takes no payload`);
    } else {
      t.check(payload);
    }
    const rt = /** @type {Runtime} */ (inst.runtime);
    if (rt.viewing > 0) throw new Program_Error(`${c.name}.${name}: a message sent while a view is computed`);
    if (!inst.alive) throw new Program_Error(`${c.name}.${name}: the component is not on the page`);
    rt.queue.push({ inst, name, payload });
    rt.drain();
  };
  return Object.freeze(send);
}

/** How many messages one message may lead to, itself included. */
export const MESSAGE_BUDGET = 10_000;

class Runtime {
  /**
   * @param {any} document
   * @param {(e: unknown) => void} on_error
   * @param {{ set_interval: Function, clear_interval: Function, now: () => number }} timers
   */
  constructor(document, on_error, timers) {
    this.document = document;
    this.on_error = on_error;
    this.timers = timers;
    this.viewing = 0;
    this.busy = false;
    /** @type {{ inst: any, name: string, payload: any }[]} */
    this.queue = [];
    /** @type {any} */
    this.root = null;
    this.host = null;
  }

  /** Run F, sending what it throws to on_error. @param {() => void} f */
  guard(f) {
    try {
      f();
    } catch (e) {
      this.on_error(e);
    }
  }

  // Each message in turn: update, resolve, and only then commit. A
  // failure leaves that component's state and the page as they were. At
  // most MESSAGE_BUDGET messages follow from one: more is a loop (an
  // update whose page change sends again, say), and is stopped, the rest
  // dropped, rather than freezing the page.
  drain() {
    if (this.busy) return;
    this.busy = true;
    let handled = 0;
    try {
      while (this.queue.length > 0) {
        if (++handled > MESSAGE_BUDGET) {
          const dropped = this.queue.length;
          this.queue.length = 0;
          this.on_error(new Program_Error(`more than ${MESSAGE_BUDGET} messages from one: a loop? ${dropped} dropped`));
          break;
        }
        const { inst, name, payload } = /** @type {any} */ (this.queue.shift());
        if (!inst.alive) continue;
        this.guard(() => this.deliver(inst, name, payload));
      }
    } finally {
      this.busy = false;
    }
  }

  /** @param {any} inst @param {string} name @param {any} payload */
  deliver(inst, name, payload) {
    const c = inst.component;
    const state = c.state.check(c.update(inst.state, name, payload, inst.props));
    const root = render_view(c, inst.props, state, inst.send, this);
    const plan = resolve(inst.child, root, this, 0);
    const node = inst.node;
    inst.state = state;
    const before = inst.child;
    inst.child = commit(plan, this);
    if (before !== inst.child) retire(before);
    inst.node = inst.child.node;
    if (node !== inst.node) this.replace_node(node, inst.node);
  }

  /** A component's root changed: so does every node that showed it. @param {any} from @param {any} to */
  replace_node(from, to) {
    if (from.parentNode) from.parentNode.replaceChild(to, from);
    /** @param {Instance} i */
    const walk = (i) => {
      if (i.kind === COMPONENT) {
        if (i.child) walk(i.child);
        if (i.node === from) i.node = /** @type {Instance} */ (i.child).node;
      } else if (i.kind === ELEMENT) {
        for (const k of /** @type {Instance[]} */ (i.children)) walk(k);
      }
    };
    if (this.root) walk(this.root);
  }
}

/**
 * Show Component, given Props, as the only content of Host. Options:
 *   document  the document to make nodes in (by default Host's own)
 *   on_error  what to do with an error from a message or a handler; by
 *             default it is reported with reportError, or thrown.
 *   timers    { set_interval, clear_interval, now }: the clock the
 *             components' timers use; by default the browser's (a test
 *             gives its own, to move time by hand).
 * Returns { send, set_props, unmount, state }: send gives the top
 * component a message from outside (a server's reply, say), checked and
 * handled as one from the page.
 * @param {any} c
 * @param {Record<string, any>} props
 * @param {any} host
 * @param {{ document?: any, on_error?: (e: unknown) => void,
 *           timers?: { set_interval: Function, clear_interval: Function, now: () => number } }} [options]
 */
export function mount(c, props, host, options = {}) {
  if (!COMPONENTS.has(c)) throw new Program_Error('mount takes a component');
  if (!host || typeof host.appendChild !== 'function') throw new Program_Error('mount needs an element to show it in');
  const document = options.document ?? host.ownerDocument;
  const on_error =
    options.on_error ??
    ((e) => {
      if (typeof globalThis.reportError === 'function') globalThis.reportError(e);
      else throw e;
    });
  for (const k of Object.keys(options)) {
    if (!['document', 'on_error', 'timers'].includes(k)) throw new Program_Error(`mount: no option ${k}`);
  }
  const timers = options.timers ?? {
    set_interval: (/** @type {Function} */ f, /** @type {number} */ ms) => globalThis.setInterval(f, ms),
    clear_interval: (/** @type {any} */ id) => globalThis.clearInterval(id),
    now: () => Date.now(),
  };
  for (const k of ['set_interval', 'clear_interval', 'now']) {
    if (typeof (/** @type {any} */ (timers))[k] !== 'function') throw new Program_Error(`mount: timers.${k} must be a function`);
  }
  const rt = new Runtime(document, on_error, timers);
  const v = h(c, props);
  const plan = resolve(null, v, rt, 0);
  rt.root = commit(plan, rt);
  rt.host = host;
  while (host.firstChild) host.removeChild(host.firstChild);
  host.appendChild(rt.root.node);
  let mounted = true;
  return Object.freeze({
    /** A message for the top component, from outside the page. @param {string} name @param {any} [payload] */
    send(name, payload) {
      if (!mounted) throw new Program_Error(`${c.name}: unmounted`);
      rt.root.send(name, payload);
    },
    /** New props: checked, every view computed, then the page changed. @param {Record<string, any>} next */
    set_props(next) {
      if (!mounted) throw new Program_Error(`${c.name}: unmounted`);
      if (rt.busy || rt.viewing > 0) throw new Program_Error(`${c.name}: set_props during a change`);
      const nv = h(c, next);
      const p = resolve(rt.root, nv, rt, 0);
      const node = rt.root.node;
      rt.root = commit(p, rt);
      if (rt.root.node !== node) host.replaceChild(rt.root.node, node);
    },
    unmount() {
      if (!mounted) return;
      mounted = false;
      retire(rt.root);
      if (rt.root.node.parentNode === host) host.removeChild(rt.root.node);
    },
    /** The top component's state, for tests and debugging. */
    state: () => rt.root.state,
  });
}
