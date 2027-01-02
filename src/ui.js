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
import { is_type, is_or_narrows } from './brand.js';
import { Time, Interval, clock } from './time.js';
import {
  freeze, is_frozen, get_prototype, own_keys, object_create, has_own, is_array, is_finite, OBJECT_PROTOTYPE,
  string_slice, string_char_code_at, string_is_well_formed, set_has, weak_set_has, weak_set_add, weak_map_get, weak_map_set,
  matches, own, ascii_lower, push_own, map_has, map_get, set_add, map_set } from './primordials.js';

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

// Lengths set through the element's style (never a style attribute, which
// a strict Content-Security-Policy refuses): a number of pixels, 0 to
// 10,000,000. A long list's spacers need them (windows.js).
const STYLE_LENGTHS = new Map([['height_px', 'height'], ['width_px', 'width']]);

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
 * and spaces at either end, are ignored. Text that is not well-formed
 * Unicode is no address: the page would refuse to write it.
 * @param {string} url
 * @param {boolean} [picture]
 */
export function safe_url(url, picture = false) {
  if (typeof url !== 'string' || !string_is_well_formed(url)) return false;
  // As a browser reads it: tabs and line breaks anywhere are dropped, then
  // control characters and spaces in front. (Loops over a string run while
  // there is a character, s[i] !== undefined: a string's index past its end.)
  let u = '';
  for (let i = 0; url[i] !== undefined; i++) {
    const c = string_char_code_at(url, i);
    if (c !== 9 && c !== 10 && c !== 13) u += url[i];
  }
  let first = 0;
  while (string_char_code_at(u, first) <= 0x20) first++;   //  past the end it is NaN, which stops it
  // The first of : / ? #. Only a colon before the others names a scheme;
  // after one of them, or with none, the address is relative. Text before
  // the colon that is no well-formed scheme is no allowed one either, so
  // it is refused without being parsed.
  let end = first;
  while (u[end] !== undefined && u[end] !== ':' && u[end] !== '/' && u[end] !== '?' && u[end] !== '#') end++;
  if (u[end] !== ':') return true;
  const scheme = ascii_lower(string_slice(u, first, end));
  if (scheme === 'http' || scheme === 'https' || scheme === 'mailto') return true;
  if (!(picture && scheme === 'data')) return false;
  const head = ascii_lower(string_slice(u, first, first + 16));
  for (let k = 0; k < PICTURE_KINDS.length; k++) {
    const lead = `data:image/${PICTURE_KINDS[k]}`;
    if (string_slice(head, 0, lead.length) === lead && (head[lead.length] === ';' || head[lead.length] === ',')) return true;
  }
  return false;
}

const PICTURE_KINDS = freeze(['png', 'gif', 'jpeg', 'webp']);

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
  if (v === null || typeof v !== 'object' || is_array(v)) return false;
  const proto = get_prototype(v);
  return proto === OBJECT_PROTOTYPE || proto === null;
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
  for (let i = 0; i < given.length; i++) {
    const c = given[i];
    if (c === null || c === false) continue;
    if (is_array(c)) flatten(c, where, out);
    else if (typeof c === 'string') push_own(out, freeze({ kind: TEXT, text: c }));
    else if (typeof c === 'number') {
      if (!is_finite(c)) throw new Constraint_Error(`${where}: ${c} is not a number to show`);
      push_own(out, freeze({ kind: TEXT, text: '' + c }));
    } else if (typeof c === 'object' && (c.kind === ELEMENT || c.kind === COMPONENT) && is_frozen(c)) {
      push_own(out, c);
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
  if (tag !== null && typeof tag === 'object' && weak_set_has(COMPONENTS, tag)) {
    if (children.length > 0) throw new Program_Error(`${tag.name}: a component takes props, not children`);
    const given = attributes ?? {};
    if (!is_plain(given)) throw new Program_Error(`${tag.name}: the props must be a plain object`);
    // Its own key only: never one a polluted prototype lends it.
    const key = own(given, 'key');
    check_key(key, tag.name);
    const props = object_create(null);
    const names = own_keys(given);
    for (let i = 0; i < names.length; i++) {
      if (names[i] !== 'key') props[names[i]] = given[names[i]];
    }
    return freeze({ kind: COMPONENT, component: tag, props: tag.props.make(props), key });
  }
  if (typeof tag !== 'string' || !set_has(TAGS, tag)) throw new Program_Error(`<${shown(tag)}> is not an element Firmamentum writes`);
  const given = attributes ?? {};
  if (!is_plain(given)) throw new Program_Error(`<${tag}>: the attributes must be a plain object`);
  /** @type {Record<string, string | boolean>} */
  const attrs = object_create(null);
  /** @type {Record<string, Function>} */
  const events = object_create(null);
  let key;
  const names = own_keys(given);
  for (let i = 0; i < names.length; i++) {
    const name = names[i];
    if (typeof name !== 'string') throw new Program_Error(`<${tag}>: an attribute must be named by a string`);
    const v = given[name];
    if (name === 'key') {
      check_key(v, `<${tag}>`);
      key = v;
    } else if (string_slice(name, 0, 3) === 'on_') {
      const ev = string_slice(name, 3);
      if (!set_has(EVENTS, ev)) throw new Program_Error(`<${tag}>: no event ${ev}`);
      if (typeof v !== 'function') throw new Program_Error(`<${tag}>: ${name} must be a function`);
      events[ev] = v;
    } else {
      attrs[name] = attribute_value(tag, name, v);
    }
  }
  if (attrs.target !== undefined) {
    // A page opened in a new tab must not reach back to this one.
    const rel = typeof attrs.rel === 'string' ? words(attrs.rel) : [];
    if (!has_word(rel, 'noopener')) push_own(rel, 'noopener');
    if (!has_word(rel, 'noreferrer')) push_own(rel, 'noreferrer');
    let joined = '';
    for (let i = 0; i < rel.length; i++) joined += (i > 0 ? ' ' : '') + rel[i];
    attrs.rel = joined;
  }
  if (tag === 'button' && attrs.type === undefined) attrs.type = 'button';   // never a submit by surprise
  if (tag === 'button' && !set_has(BUTTON_TYPES, '' + attrs.type)) throw new Constraint_Error(`<button>: no type ${shown(attrs.type)}`);
  // A browser lets no page fill in a file field: it would fail as the page changed.
  if (tag === 'input' && typeof attrs.type === 'string' && ascii_lower(attrs.type) === 'file' && typeof attrs.value === 'string' && attrs.value !== '') {
    throw new Constraint_Error('<input type=file>: only the visitor can choose its file, so it takes no value');
  }
  const kids = flatten(children, `<${tag}>`, []);
  if (set_has(EMPTY, tag) && kids.length > 0) throw new Program_Error(`<${tag}> holds no children`);
  if (tag === 'textarea' && kids.length > 0) throw new Program_Error('<textarea>: give its text as value');
  return freeze({
    kind: ELEMENT, tag, attrs: freeze(attrs), events: freeze(events), key, children: freeze(kids),
  });
}

/** The words of S, split at spaces, tabs and line breaks. @param {string} s */
function words(s) {
  /** @type {string[]} */
  const out = [];
  let word = '';
  for (let i = 0; i <= s.length; i++) {
    const c = s[i] === undefined ? 32 : string_char_code_at(s, i);   //  the end ends the last word
    if (c === 32 || c === 9 || c === 10 || c === 12 || c === 13) {
      if (word !== '') push_own(out, word);
      word = '';
    } else {
      word += s[i];
    }
  }
  return out;
}

/** @param {string[]} list @param {string} w */
function has_word(list, w) {
  for (let i = 0; list[i] !== undefined; i++) if (list[i] === w) return true;
  return false;
}

/** @param {any} key @param {string} where */
function check_key(key, where) {
  if (key === undefined) return;
  if (!(typeof key === 'string' || (typeof key === 'number' && is_finite(key)))) {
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
  if (map_has(STYLE_LENGTHS, name)) {
    if (typeof v !== 'number' || !(v >= 0 && v <= 10_000_000)) throw new Constraint_Error(`<${tag}>: ${name} must be a number of pixels from 0 to 10000000, not ${shown(v)}`);
    return '' + v;
  }
  if (!(set_has(ATTRIBUTES, name) || matches(DATA_NAME, name) || matches(ARIA_NAME, name))) {
    throw new Program_Error(`<${tag}>: no attribute ${name}`);
  }
  let s;
  if (typeof v === 'boolean') {
    if (set_has(URL_ATTRIBUTES, name)) throw new Program_Error(`<${tag}>: ${name} must be an address`);
    // An aria- attribute's true is the word: written empty it means nothing.
    if (v && matches(ARIA_NAME, name)) return 'true';
    return v;
  } else if (typeof v === 'number') {
    if (!is_finite(v)) throw new Constraint_Error(`<${tag}>: ${name} is ${v}`);
    s = '' + v;
  } else if (typeof v === 'string') {
    if (!string_is_well_formed(v)) throw new Constraint_Error(`<${tag}>: ${name} is not well-formed Unicode`);
    s = v;
  } else {
    throw new Program_Error(`<${tag}>: ${name} is ${shown(v)}, not a string, number or boolean`);
  }
  if (set_has(URL_ATTRIBUTES, name) && !safe_url(s, tag === 'img' && name === 'src')) {
    throw new Constraint_Error(`<${tag}>: ${name} ${shown(s)} is not an address a page may use`);
  }
  if (name === 'target' && !matches(TARGET, s)) throw new Constraint_Error(`<${tag}>: no target ${shown(s)}`);
  if ((name === 'id' || name === 'name') && clobbers(tag, name, s)) {
    throw new Constraint_Error(`<${tag}>: the ${name} ${shown(s)} is a name the page itself uses (document.${s}, a form's ${s}): pick another`);
  }
  return s;
}

// DOM clobbering: an element's name (or id) becomes a property of the
// document (<img name=createElement> replaces document.createElement) and
// of the form it is in (<input name=appendChild>), and these two let it
// shadow their own methods, the ones the page and Firmamentum call. Such a
// name is refused. (The window's named elements never shadow what it has,
// so an id like "top" is fine.)

// The names that matter wherever Firmamentum runs, a browser or not.
// Every node's, which both a document and a form have.
const NODE_NAMES = [
  'appendChild', 'insertBefore', 'removeChild', 'replaceChild', 'setAttribute', 'getAttribute', 'removeAttribute',
  'hasAttribute', 'addEventListener', 'removeEventListener', 'dispatchEvent', 'firstChild', 'lastChild',
  'nextSibling', 'parentNode', 'childNodes', 'ownerDocument', 'nodeName', 'nodeType', 'style', 'attributes',
  'children', 'querySelector', 'querySelectorAll', 'constructor', 'prototype', 'toString', 'valueOf',
  'hasOwnProperty', 'isPrototypeOf', '__proto__',
];
const DOCUMENT_NAMES = new Set([...NODE_NAMES,
  'createElement', 'createTextNode', 'getElementById', 'location', 'cookie', 'domain', 'body', 'head',
  'documentElement', 'defaultView', 'forms', 'images', 'links', 'scripts']);
const FORM_NAMES = new Set([...NODE_NAMES,
  'elements', 'length', 'action', 'method', 'submit', 'reset', 'requestSubmit', 'checkValidity', 'reportValidity',
  'encoding', 'enctype', 'target', 'noValidate', 'acceptCharset']);
// Which elements a browser lets shadow: on the document, a named img,
// form, embed, object or iframe, and an img, embed or object by its id; on
// a form, any of its controls by name or id.
const DOCUMENT_BY_NAME = new Set(['img', 'form', 'embed', 'object', 'iframe']);
const DOCUMENT_BY_ID = new Set(['img', 'embed', 'object']);
const FORM_CONTROLS = new Set(['input', 'button', 'select', 'textarea', 'fieldset', 'output', 'object', 'img']);

// A form also has every property an element has (title, id, lang...):
// shadowing those is harmless and the names are ordinary field names, so on
// a form only the list counts. The document's own are checked in full.
/** What a page's names could shadow: its document. @param {any} doc @returns {object[]} */
export function page_objects(doc) {
  return doc === undefined ? [] : [doc];
}
const PAGE_OBJECTS = page_objects(globalThis.document);   //  worked out once, as Firmamentum loads

/**
 * Whether a TAG whose ATTRIBUTE (id or name) is S would shadow something
 * the page uses: a name on the list, or one the page's document or forms
 * have, where the browser lets that element shadow them.
 * @param {string} tag @param {string} attribute @param {string} s @param {object[]} [objects]
 */
export function clobbers(tag, attribute, s, objects = PAGE_OBJECTS) {
  const on_document = set_has(attribute === 'name' ? DOCUMENT_BY_NAME : DOCUMENT_BY_ID, tag);
  const on_form = set_has(FORM_CONTROLS, tag);
  if (on_form && set_has(FORM_NAMES, s)) return true;
  if (!on_document) return false;
  if (set_has(DOCUMENT_NAMES, s)) return true;
  return objects.length > 0 && s in objects[0];
}


const DATA_NAME = /^data-[a-z][a-z0-9-]*$/;
const ARIA_NAME = /^aria-[a-z]+$/;
const TARGET = /^_(blank|self|parent|top)$/;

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
  if (typeof name !== 'string' || !matches(IDENTIFIER, name)) throw new Program_Error(`a component's name must be an Ada identifier`);
  if (!is_plain(spec)) throw new Program_Error(`${name}: the spec must be a plain object`);
  const parts = own_keys(spec);
  for (let i = 0; i < parts.length; i++) {
    if (!set_has(PARTS, parts[i])) throw new Program_Error(`${name}: no part ${String(parts[i])}`);
  }
  // Every part read as the spec's own: a polluted prototype lends none.
  const props = own(spec, 'props');
  const state = own(spec, 'state');
  for (const [k, t] of [['props', props], ['state', state]]) {
    if (!is_type(t) || t.kind !== 'record') throw new Program_Error(`${name}: ${k} must be a record type`);
  }
  const init = own(spec, 'init');
  const update = own(spec, 'update');
  const view = own(spec, 'view');
  for (const [k, f] of [['init', init], ['update', update], ['view', view]]) {
    if (typeof f !== 'function') throw new Program_Error(`${name}: ${k} must be a function`);
  }
  const given_messages = own(spec, 'messages');
  if (!is_plain(given_messages)) throw new Program_Error(`${name}: messages must be a plain object`);
  const messages = object_create(null);
  const message_names = own_keys(given_messages);
  for (let i = 0; i < message_names.length; i++) {
    const m = message_names[i];
    if (typeof m !== 'string' || !matches(IDENTIFIER, m)) throw new Program_Error(`${name}: ${String(m)} is not a message name`);
    const t = given_messages[m];
    if (t !== null && !is_type(t)) throw new Program_Error(`${name}.${m}: the payload must be a type or null`);
    messages[m] = t;
  }
  const given_every = own(spec, 'every') ?? {};
  if (!is_plain(given_every)) throw new Program_Error(`${name}: every must be a plain object`);
  const every = object_create(null);
  const timed = own_keys(given_every);
  for (let i = 0; i < timed.length; i++) {
    const m = timed[i];
    const ms = given_every[m];
    if (typeof m !== 'string' || !has_own(messages, m)) throw new Program_Error(`${name}: every names ${String(m)}, which is not a message`);
    if (messages[m] !== null && !is_or_narrows(messages[m], Time)) throw new Program_Error(`${name}.${m}: a timed message carries the Time or nothing`);
    if (!Interval.valid(ms)) throw new Program_Error(`${name}.${m}: every ${shown(ms)} ms: an interval is a whole number from 16 ms`);
    every[m] = ms;
  }
  const c = freeze({
    kind: 'component', name, props, state, init, messages: freeze(messages), update, view, every: freeze(every),
  });
  weak_set_add(COMPONENTS, c);
  return c;
}

const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
const PARTS = new Set(['props', 'state', 'init', 'messages', 'update', 'view', 'every']);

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
  if (root === null || typeof root !== 'object' || !(root.kind === ELEMENT || root.kind === COMPONENT) || !is_frozen(root)) {
    throw new Program_Error(`${c.name}: view must return one element or component, not ${shown(root)}`);
  }
  audit(root, c.name);
  return root;
}

// ------------------------------------------------------------ accessibility
//
// Every view is checked before it reaches the page, as its attributes are:
// a page some people cannot use is refused like one that is unsafe.
//
// * A picture has alt text (alt: '' for one that only decorates).
// * A button, and a link, have a name: text, a picture's alt text,
//   aria-label, aria-labelledby or title.
// * A form field has a label: a <label> round it, or a <label for> its id
//   in the same view, or aria-label, aria-labelledby or title.
// * Headings do not skip a level going down (an <h4> straight after an
//   <h2>), within a view.
// * No id is used twice in a view.

const UNLABELLED_INPUTS = new Set(['hidden', 'submit', 'reset', 'button', 'image']);

/** Whether a node, or anything in it, gives it a name. @param {any} v */
function named(v) {
  if (v.kind === TEXT) return !blank(v.text);
  if (v.kind === COMPONENT) return true;   //  what it shows is checked by its own view
  const a = v.attrs;
  if (v.tag === 'img') return typeof a.alt === 'string' && !blank(a.alt);
  for (let i = 0; v.children[i] !== undefined; i++) if (named(v.children[i])) return true;
  return false;
}

/** Whether S is empty or only spaces. @param {string} s */
function blank(s) {
  for (let i = 0; s[i] !== undefined; i++) {
    const c = string_char_code_at(s, i);
    if (!(c === 32 || c === 9 || c === 10 || c === 12 || c === 13 || c === 0xa0)) return false;
  }
  return true;
}

/** Whether attributes A name the element themselves. @param {any} a */
function self_named(a) {
  return (typeof a['aria-label'] === 'string' && !blank(a['aria-label']))
    || (typeof a['aria-labelledby'] === 'string' && !blank(a['aria-labelledby']))
    || (typeof a.title === 'string' && !blank(a.title));
}

/** @param {any} root @param {string} where */
function audit(root, where) {
  const ids = new Set();
  const label_for = new Set();
  /** @type {{ id: string, tag: string }[]} */
  const wanting = [];
  let heading = 0;
  /** @param {any} v @param {boolean} in_label */
  const walk = (v, in_label) => {
    if (v.kind !== ELEMENT) return;
    const a = v.attrs;
    const tag = v.tag;
    if (typeof a.id === 'string') {
      if (set_has(ids, a.id)) throw new Program_Error(`${where}: the id ${shown(a.id)} is used twice`);
      set_add(ids, a.id);
    }
    if (tag.length === 2 && tag[0] === 'h' && tag[1] >= '1' && tag[1] <= '6') {
      const level = string_char_code_at(tag, 1) - 48;
      if (heading > 0 && level > heading + 1) throw new Program_Error(`${where}: <${tag}> after <h${heading}> skips a level`);
      heading = level;
    }
    if (tag === 'img' && typeof a.alt !== 'string') {
      throw new Program_Error(`${where}: <img> needs alt text (alt: '' for a picture that only decorates)`);
    }
    if ((tag === 'button' || (tag === 'a' && a.href !== undefined)) && !self_named(a) && !named(v)) {
      throw new Program_Error(`${where}: <${tag}> needs a name: text, aria-label or title`);
    }
    if (tag === 'label' && typeof a.for === 'string') set_add(label_for, a.for);
    const type = typeof a.type === 'string' ? ascii_lower(a.type) : 'text';
    if (tag === 'input' && (type === 'submit' || type === 'reset' || type === 'button')) {
      if (!self_named(a) && !(typeof a.value === 'string' && !blank(a.value))) throw new Program_Error(`${where}: <input type=${type}> needs a value or aria-label`);
    } else if (tag === 'input' && type === 'image') {
      if (!(typeof a.alt === 'string' && !blank(a.alt)) && !self_named(a)) throw new Program_Error(`${where}: <input type=image> needs alt text`);
    } else if ((tag === 'input' && !set_has(UNLABELLED_INPUTS, type)) || tag === 'select' || tag === 'textarea') {
      if (!in_label && !self_named(a)) {
        if (typeof a.id !== 'string') throw new Program_Error(`${where}: <${tag}> needs a label: a <label> round it, an id a <label for> names, or aria-label`);
        push_own(wanting, { id: a.id, tag });
      }
    }
    for (let i = 0; v.children[i] !== undefined; i++) walk(v.children[i], in_label || tag === 'label');
  };
  walk(root, false);
  for (let i = 0; i < wanting.length; i++) {
    if (!set_has(label_for, wanting[i].id)) throw new Program_Error(`${where}: <${wanting[i].tag} id=${wanting[i].id}> has no <label for=${wanting[i].id}> in the same view`);
  }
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
    if (set_has(seen, n.key)) throw new Program_Error(`<${tag}>: the key ${shown(n.key)} is used twice`);
    set_add(seen, n.key);
  }
  /** @type {Map<any, Instance>} */
  const by_key = new Map();
  for (const o of olds) if (o.key !== undefined) map_set(by_key, o.key, o);
  return news.map((n) => resolve(map_get(by_key, n.key) ?? null, n, rt, depth + 1));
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
  const old_attrs = inst.attrs;
  set_attributes(inst, v.attrs);
  set_events(inst, v.events, rt);
  const olds = /** @type {Instance[]} */ (inst.children);
  // The elements they are on the page as now: a component kept may still
  // show itself as another element, and the one it was must go.
  const shown_as = olds.map((o) => o.node);
  const kids = /** @type {Plan[]} */ (p.children).map((c) => commit(c, rt));
  const kept = new Set(kids);
  for (let i = 0; i < olds.length; i++) {
    const gone = !set_has(kept, olds[i]);
    if ((gone || olds[i].node !== shown_as[i]) && shown_as[i].parentNode === inst.node) inst.node.removeChild(shown_as[i]);
    if (gone) retire(olds[i]);
  }
  // In order, from the last: each before the one after it.
  let next = null;
  for (let i = kids.length - 1; i >= 0; i--) {
    const n = kids[i].node;
    if (n.parentNode !== inst.node || n.nextSibling !== next) inst.node.insertBefore(n, next);
    next = n;
  }
  inst.children = kids;
  if (PROPERTIES_OF(v.tag)) set_properties(inst, v.attrs, old_attrs);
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
    if (!(name in attrs) || attrs[name] === false) {
      if (map_has(STYLE_LENGTHS, name)) node.style.removeProperty(map_get(STYLE_LENGTHS, name));
      else node.removeAttribute(name);
    }
  }
  for (const [name, value] of Object.entries(attrs)) {
    if (value === false || old[name] === value) continue;
    if (map_has(STYLE_LENGTHS, name)) node.style.setProperty(map_get(STYLE_LENGTHS, name), `${value}px`);
    else node.setAttribute(name, value === true ? '' : value);
  }
  inst.attrs = attrs;
}

/**
 * The live value of a field is the state's, whatever was typed since. One
 * the view no longer gives is as one it gave as false or '' (an option's
 * value, which is then its text, and a select's, which its options say,
 * are left to the browser).
 * @param {Instance} inst
 * @param {Record<string, string | boolean>} attrs
 * @param {Record<string, string | boolean>} old
 */
function set_properties(inst, attrs, old) {
  for (const name of PROPERTIES) {
    if (!(name in attrs)) {
      if (!(name in old)) continue;
      if (name !== 'value') inst.node[name] = false;
      else if (inst.tag === 'input' || inst.tag === 'textarea') {
        inst.node.value = '';
        inst.node.removeAttribute('value');   //  a checkbox's value is its attribute, just made ''
      }
      continue;
    }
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
        // A listener and its handler are always removed together.
        const handler = /** @type {Function} */ (handlers.get(ev));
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
      rt.guard(() => inst.send(m, c.messages[m] !== null ? clock(rt.timers.now) : undefined));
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
  // Declared as fields, so each is the instance's own from the start: an
  // assignment below cannot reach a setter planted on Object.prototype.
  document;
  on_error;
  timers;
  viewing;
  busy;
  queue;
  root;
  host;
  gone;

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
    this.gone = false;   //  once unmounted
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
    if (this.gone) return;   //  unmounted by the update itself: nothing more is shown
    const node = inst.node;
    inst.state = state;
    const before = inst.child;
    inst.child = commit(plan, this);
    if (before !== inst.child) retire(before);
    inst.node = inst.child.node;
    if (node !== inst.node) this.replace_node(node, inst.node);
    if (this.gone) retire(this.root);   //  unmounted while the page changed: what was shown since goes too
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

/** What is shown in each element now: how to take it away. @type {WeakMap<object, () => void>} */
const SHOWN_IN = new WeakMap();

const MOUNT_OPTIONS = new Set(['document', 'on_error', 'timers']);

/**
 * Show Component, given Props, as the only content of Host (what was
 * mounted there before is unmounted). Options:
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
  if (!weak_set_has(COMPONENTS, c)) throw new Program_Error('mount takes a component');
  if (!host || typeof host.appendChild !== 'function') throw new Program_Error('mount needs an element to show it in');
  if (!is_plain(options)) throw new Program_Error('mount: the options must be a plain object');
  const names = own_keys(options);
  for (let i = 0; i < names.length; i++) {
    if (!set_has(MOUNT_OPTIONS, names[i])) throw new Program_Error(`mount: no option ${String(names[i])}`);
  }
  // Each option the caller's own: a polluted prototype's document or timers
  // would otherwise build the page.
  const document = own(options, 'document') ?? host.ownerDocument;
  const on_error =
    own(options, 'on_error') ??
    ((/** @type {unknown} */ e) => {
      if (typeof globalThis.reportError === 'function') globalThis.reportError(e);
      else throw e;
    });
  if (typeof on_error !== 'function') throw new Program_Error('mount: on_error must be a function');
  const given_timers = own(options, 'timers');
  const timers = given_timers === undefined
    ? {
      set_interval: (/** @type {Function} */ f, /** @type {number} */ ms) => globalThis.setInterval(f, ms),
      clear_interval: (/** @type {any} */ id) => globalThis.clearInterval(id),
      now: () => Date.now(),
    }
    : {
      set_interval: own(given_timers, 'set_interval'),
      clear_interval: own(given_timers, 'clear_interval'),
      now: own(given_timers, 'now'),
    };
  for (const k of ['set_interval', 'clear_interval', 'now']) {
    if (typeof (/** @type {any} */ (timers))[k] !== 'function') throw new Program_Error(`mount: timers.${k} must be a function`);
  }
  const rt = new Runtime(document, on_error, timers);
  const v = h(c, props);
  const plan = resolve(null, v, rt, 0);
  rt.root = commit(plan, rt);
  rt.host = host;
  // What was mounted here before is unmounted, not only wiped: its timers
  // must not run on with nothing to show.
  weak_map_get(SHOWN_IN, host)?.();
  while (host.firstChild) host.removeChild(host.firstChild);
  host.appendChild(rt.root.node);
  const handle = Object.freeze({
    /** A message for the top component, from outside the page. @param {string} name @param {any} [payload] */
    send(name, payload) {
      rt.root.send(name, payload);   //  refused once unmounted: the component is no longer on the page
    },
    /** New props: checked, every view computed, then the page changed. @param {Record<string, any>} next */
    set_props(next) {
      if (rt.gone) throw new Program_Error(`${c.name}: unmounted`);
      if (rt.busy || rt.viewing > 0) throw new Program_Error(`${c.name}: set_props during a change`);
      const nv = h(c, next);
      const p = resolve(rt.root, nv, rt, 0);
      if (rt.gone) return;   //  unmounted by a view
      const node = rt.root.node;
      // Busy while the page changes: taking a field away blurs it, and a
      // message its handler sends then waits until the change is whole.
      rt.busy = true;
      try {
        rt.root = commit(p, rt);
        if (rt.root.node !== node && node.parentNode === host) host.replaceChild(rt.root.node, node);
        if (rt.gone) retire(rt.root);
      } finally {
        rt.busy = false;
      }
      rt.drain();
    },
    unmount() {
      if (rt.gone) return;
      rt.gone = true;
      // Busy, for the same reason; what is sent as the page goes is for
      // components no longer there, and is dropped.
      const busy = rt.busy;
      rt.busy = true;
      try {
        if (rt.root.node.parentNode === host) host.removeChild(rt.root.node);
      } finally {
        retire(rt.root);
        rt.queue.length = 0;
        rt.busy = busy;
      }
    },
    /** The top component's state, for tests and debugging. */
    state: () => rt.root.state,
  });
  weak_map_set(SHOWN_IN, host, handle.unmount);
  return handle;
}
