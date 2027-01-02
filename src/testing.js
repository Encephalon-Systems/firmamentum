// @ts-check
// Testing a page without a browser: a small document (enough of the DOM
// for Firmamentum), and render(), which shows a component in it and does
// what a user does (clicks, types, ticks, chooses, submits, scrolls) and
// moves time by hand.
//
//   import { render } from 'firmamentum/testing';
//   const page = render(Signup_Page, {});
//   page.type(page.by_label('Your name'), 'Ann');
//   page.submit(page.find('form'));
//   assert.equal(page.text_of(page.find('.field-error')), '');
//
// Import it from tests only: it is not part of the page.

import { mount } from './ui.js';

// -------------------------------------------------------------- the document

/** A document that counts the changes made to it. */
export class Fake_Document {
  constructor() {
    this.changes = 0;
  }
  /** @param {string} tag */
  createElement(tag) {
    return new Fake_Element(this, tag);
  }
  /** @param {string} text */
  createTextNode(text) {
    return new Fake_Text(this, text);
  }
}

class Fake_Node {
  /** @param {Fake_Document} doc */
  constructor(doc) {
    this.ownerDocument = doc;
    /** @type {Fake_Element | null} */
    this.parentNode = null;
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const list = this.parentNode.childNodes;
    return list[list.indexOf(this) + 1] ?? null;
  }
}

export class Fake_Text extends Fake_Node {
  /** @param {Fake_Document} doc @param {string} text */
  constructor(doc, text) {
    super(doc);
    this._data = text;
  }
  get data() {
    return this._data;
  }
  set data(v) {
    this.ownerDocument.changes++;
    this._data = String(v);
  }
  get textContent() {
    return this._data;
  }
  get html() {
    return this._data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

/** An element's style: the properties set, in order. */
class Fake_Style {
  /** @param {Fake_Document} doc */
  constructor(doc) {
    this.doc = doc;
    /** @type {Map<string, string>} */
    this.properties = new Map();
  }
  /** @param {string} name @param {string} value */
  setProperty(name, value) {
    this.doc.changes++;
    this.properties.set(name, String(value));
  }
  /** @param {string} name */
  removeProperty(name) {
    this.doc.changes++;
    this.properties.delete(name);
  }
  /** @param {string} name */
  getPropertyValue(name) {
    return this.properties.get(name) ?? '';
  }
}

/** The events a browser gives to their own element only. */
const STAYS = new Set(['focus', 'blur', 'scroll', 'load', 'error', 'mouseenter', 'mouseleave', 'pointerenter', 'pointerleave', 'toggle', 'invalid']);

export class Fake_Element extends Fake_Node {
  /** @param {Fake_Document} doc @param {string} tag */
  constructor(doc, tag) {
    super(doc);
    this.tagName = tag;
    /** @type {Map<string, string>} */
    this.attributes = new Map();
    /** @type {Fake_Node[]} */
    this.childNodes = [];
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
    this.style = new Fake_Style(doc);
    this.value = '';
    this.checked = false;
    this.selected = false;
    this.scrollTop = 0;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  /** @param {string} name @param {string} value */
  setAttribute(name, value) {
    this.ownerDocument.changes++;
    this.attributes.set(name, String(value));
  }
  /** @param {string} name */
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  /** @param {string} name */
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  /** @param {string} name */
  removeAttribute(name) {
    this.ownerDocument.changes++;
    this.attributes.delete(name);
  }
  /** @param {Fake_Node} n */
  _detach(n) {
    if (n.parentNode) {
      const list = n.parentNode.childNodes;
      list.splice(list.indexOf(n), 1);
      n.parentNode = null;
    }
  }
  /** @param {Fake_Node} n */
  appendChild(n) {
    return this.insertBefore(n, null);
  }
  /** @param {Fake_Node} n @param {Fake_Node | null} ref */
  insertBefore(n, ref) {
    if (ref !== null && ref.parentNode !== this) throw new Error('insertBefore: not a child');
    this.ownerDocument.changes++;
    this._detach(n);
    const at = ref === null ? this.childNodes.length : this.childNodes.indexOf(ref);
    this.childNodes.splice(at, 0, n);
    n.parentNode = this;
    return n;
  }
  /** @param {Fake_Node} n */
  removeChild(n) {
    if (n.parentNode !== this) throw new Error('removeChild: not a child');
    this.ownerDocument.changes++;
    this._detach(n);
    return n;
  }
  /** @param {Fake_Node} n @param {Fake_Node} old */
  replaceChild(n, old) {
    if (old.parentNode !== this) throw new Error('replaceChild: not a child');
    this.insertBefore(n, old);
    this.removeChild(old);
    return old;
  }
  /** @param {string} type @param {Function} f */
  addEventListener(type, f) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    /** @type {Set<Function>} */ (this.listeners.get(type)).add(f);
  }
  /** @param {string} type @param {Function} f */
  removeEventListener(type, f) {
    this.listeners.get(type)?.delete(f);
  }
  /**
   * Fire an event of Type here, with Extra as its fields: this element
   * hears it, then each one around it, as in a browser (only this one,
   * for the kinds a browser does not pass on).
   * @param {string} type @param {Record<string, any>} [extra]
   */
  fire(type, extra = {}) {
    let stopped = false;
    const event = {
      type, target: this, button: 0, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { stopped = true; }, ...extra,
    };
    /** @type {Fake_Element | null} */
    let at = this;
    while (at !== null && !stopped) {
      for (const f of [...(at.listeners.get(type) ?? [])]) f(event);
      at = STAYS.has(type) ? null : at.parentNode;
    }
    return event;
  }
  /** Its text, and its children's, as a reader sees it. @returns {string} */
  get textContent() {
    return this.childNodes.map((c) => /** @type {any} */ (c).textContent).join('');
  }
  /** The element as HTML, attributes in the order set. @returns {string} */
  get html() {
    const attrs = [...this.attributes].map(([k, v]) => ` ${k}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    const style = this.style.properties.size === 0 ? ''
      : ` style="${[...this.style.properties].map(([k, v]) => `${k}: ${v}`).join('; ')}"`;
    return `<${this.tagName}${attrs}${style}>${this.childNodes.map((c) => /** @type {any} */ (c).html).join('')}</${this.tagName}>`;
  }
  /** Every element below this one, depth first. @returns {Fake_Element[]} */
  elements() {
    /** @type {Fake_Element[]} */
    const all = [];
    /** @param {Fake_Element} e */
    const walk = (e) => {
      for (const c of e.childNodes) {
        if (c instanceof Fake_Element) {
          all.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return all;
  }
  /** The Nth element below this one that SELECTOR matches (see select). @param {string} selector @param {number} [n] */
  find(selector, n = 0) {
    return select(this, selector)[n];
  }
}

// ---------------------------------------------------------------- selectors

/**
 * The elements below ROOT that SELECTOR matches, depth first. A selector
 * is one or more compound selectors joined by spaces (a descendant of a
 * descendant), each a tag, #id, .class and [name] or [name=value], in any
 * mix: 'form .field input[type=checkbox]'.
 * @param {Fake_Element} root
 * @param {string} selector
 */
export function select(root, selector) {
  const steps = selector.trim().split(/\s+/).map(compound);
  /** @type {Fake_Element[]} */
  let found = [root];
  for (const step of steps) {
    const next = new Set();
    for (const f of found) for (const e of f.elements()) if (step(e)) next.add(e);
    found = root.elements().filter((e) => next.has(e));
  }
  return found;
}

/** @param {string} s */
function compound(s) {
  const re = /([a-z][a-z0-9]*)|#([A-Za-z0-9_-]+)|\.([A-Za-z0-9_-]+)|\[([a-z][a-z0-9-]*)(?:=(?:"([^"]*)"|([^\]]*)))?\]/gy;
  /** @type {((e: Fake_Element) => boolean)[]} */
  const tests = [];
  let m;
  let at = 0;
  while (at < s.length && (m = re.exec(s)) !== null) {
    at = re.lastIndex;
    const [, tag, id, cls, attr, quoted, bare] = m;
    if (tag !== undefined) tests.push((e) => e.tagName === tag);
    else if (id !== undefined) tests.push((e) => e.getAttribute('id') === id);
    else if (cls !== undefined) tests.push((e) => (e.getAttribute('class') ?? '').split(/\s+/).includes(cls));
    else {
      const want = quoted ?? bare;
      tests.push((e) => (want === undefined ? e.hasAttribute(attr) : e.getAttribute(attr) === want));
    }
  }
  if (at !== s.length || tests.length === 0) throw new Error(`select: ${JSON.stringify(s)} is not a selector this knows`);
  return (/** @type {Fake_Element} */ e) => tests.every((t) => t(e));
}

// -------------------------------------------------------------------- pages

/** A label's own words: its text without that of the fields in it (a select's options). @param {any} e @returns {string} */
function label_text(e) {
  if (!(e instanceof Fake_Element)) return e.textContent;
  if (e.tagName === 'select' || e.tagName === 'textarea') return '';
  return e.childNodes.map(label_text).join('');
}

/** What a browser lets be disabled. */
const CAN_DISABLE = new Set(['button', 'input', 'select', 'textarea', 'fieldset']);

/** Text with its runs of spaces and line breaks as one space, and none at the ends. @param {string} s */
const squeeze = (s) => s.replace(/\s+/g, ' ').trim();

/**
 * Show component C, given PROPS, in a fake document, with a clock moved by
 * hand. Options:
 *   now       the clock's time to start at, in milliseconds (by default 0)
 *   on_error  where errors go (by default they are kept in page.errors)
 * The page gives:
 *   root, document, errors      the host element, its document, the errors so far
 *   send, set_props, unmount, state   as mount gives them
 *   find(selector, n?), find_all(selector)
 *   by_label(text)   the field a label (or aria-label) of that text names
 *   by_text(text, selector?)   the element whose text, squeezed, is TEXT
 *   text_of(element?)   its text, squeezed (by default the whole page's)
 *   html()
 *   click(el), type(el, text), tick(el, ticked?), choose(el, value),
 *   submit(el), scroll(el, top)   what a user does (to a disabled field or
 *                    button, or what is in one, nothing happens)
 *   advance(ms), now()   the clock
 * @param {any} c
 * @param {Record<string, any>} props
 * @param {{ now?: number, on_error?: (e: unknown) => void }} [options]
 */
export function render(c, props, options = {}) {
  const document = new Fake_Document();
  const root = document.createElement('div');
  /** @type {unknown[]} */
  const errors = [];
  let now = options.now ?? 0;
  /** @type {Map<number, { f: Function, ms: number, next: number }>} */
  const intervals = new Map();
  let next_id = 1;
  const timers = {
    set_interval: (/** @type {Function} */ f, /** @type {number} */ ms) => {
      intervals.set(next_id, { f, ms, next: now + ms });
      return next_id++;
    },
    clear_interval: (/** @type {number} */ id) => {
      intervals.delete(id);
    },
    now: () => now,
  };
  const m = mount(c, props, root, { document, on_error: options.on_error ?? ((e) => errors.push(e)), timers });

  /** @param {any} el @param {string} what */
  const need = (el, what) => {
    if (!(el instanceof Fake_Element)) throw new Error(`${what}: there is no such element on the page`);
    return el;
  };
  /** @param {Fake_Element} el */
  const form_of = (el) => {
    /** @type {Fake_Element | null} */
    let e = el;
    while (e && e.tagName !== 'form') e = e.parentNode;
    return e;
  };

  /** Whether EL is disabled, or in a button or fieldset that is. @param {Fake_Element} el */
  const disabled = (el) => {
    /** @type {Fake_Element | null} */
    let e = el;
    while (e && !(CAN_DISABLE.has(e.tagName) && e.hasAttribute('disabled'))) e = e.parentNode;
    return e !== null;
  };

  const page = {
    root,
    document,
    errors,
    send: m.send,
    set_props: m.set_props,
    unmount: m.unmount,
    state: m.state,
    /** @param {string} selector @param {number} [n] */
    find: (selector, n = 0) => root.find(selector, n),
    /** @param {string} selector */
    find_all: (selector) => select(root, selector),
    /** @param {string} text */
    by_label(text) {
      for (const e of root.elements()) {
        if (e.getAttribute('aria-label') === text) return e;
        if (e.tagName === 'label' && squeeze(label_text(e)) === text) {
          const id = e.getAttribute('for');
          if (id !== null) return root.elements().find((x) => x.getAttribute('id') === id);
          return e.elements().find((x) => x.tagName === 'input' || x.tagName === 'select' || x.tagName === 'textarea');
        }
      }
      return undefined;
    },
    /** @param {string} text @param {string} [selector] */
    by_text(text, selector) {
      const pool = selector === undefined ? root.elements() : select(root, selector);
      // The innermost: an element whose text is TEXT and no child's is.
      return pool.find((e) => squeeze(e.textContent) === text
        && !e.elements().some((x) => x.parentNode === e && squeeze(x.textContent) === text));
    },
    /** @param {Fake_Element} [el] */
    text_of: (el = root) => squeeze(need(el, 'text_of').textContent),
    html: () => root.html,
    /** @param {Fake_Element} el */
    click(el) {
      if (disabled(need(el, 'click'))) return;
      const event = el.fire('click');
      /** @type {Fake_Element | null} */
      let b = el;
      while (b && b.tagName !== 'button') b = b.parentNode;
      if (b && b.getAttribute('type') === 'submit' && !event.defaultPrevented) {
        const f = form_of(b);
        if (f) f.fire('submit');
      }
    },
    /** @param {Fake_Element} el @param {string} text */
    type(el, text) {
      if (disabled(need(el, 'type'))) return;
      el.value = text;
      el.fire('input');
    },
    /** @param {Fake_Element} el @param {boolean} [ticked] */
    tick(el, ticked = !el?.checked) {
      if (disabled(need(el, 'tick'))) return;
      el.checked = ticked;
      el.fire('click');
      el.fire('change');
    },
    /** @param {Fake_Element} el @param {string} value */
    choose(el, value) {
      if (disabled(need(el, 'choose'))) return;
      el.value = value;
      el.fire('change');
    },
    /** @param {Fake_Element} el */
    submit(el) {
      const f = form_of(need(el, 'submit'));
      if (!f) throw new Error('submit: the element is in no form');
      return f.fire('submit');
    },
    /** @param {Fake_Element} el @param {number} top */
    scroll(el, top) {
      need(el, 'scroll');
      el.scrollTop = top;
      el.fire('scroll');
    },
    /** Move the clock MS milliseconds on, running each timer as it falls due. @param {number} ms */
    advance(ms) {
      const until = now + ms;
      for (;;) {
        let due = null;
        for (const t of intervals.values()) if (t.next <= until && (due === null || t.next < due.next)) due = t;
        if (due === null) break;
        now = due.next;
        due.next += due.ms;
        due.f();
      }
      now = until;
    },
    now: () => now,
  };
  return Object.freeze(page);
}
