// A small document, enough of the DOM for the UI's tests, so that they
// need nothing from npm. It counts the changes made to it, which is how
// the tests see that an update touched only what changed.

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
  get html() {
    return this._data.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
}

export class Fake_Element extends Fake_Node {
  constructor(doc, tag) {
    super(doc);
    this.tagName = tag;
    /** @type {Map<string, string>} */
    this.attributes = new Map();
    /** @type {Fake_Node[]} */
    this.childNodes = [];
    /** @type {Map<string, Set<Function>>} */
    this.listeners = new Map();
    this.value = '';
    this.checked = false;
    this.selected = false;
  }
  get firstChild() {
    return this.childNodes[0] ?? null;
  }
  setAttribute(name, value) {
    this.ownerDocument.changes++;
    this.attributes.set(name, String(value));
  }
  getAttribute(name) {
    return this.attributes.get(name) ?? null;
  }
  hasAttribute(name) {
    return this.attributes.has(name);
  }
  removeAttribute(name) {
    this.ownerDocument.changes++;
    this.attributes.delete(name);
  }
  _detach(n) {
    if (n.parentNode) {
      const list = n.parentNode.childNodes;
      list.splice(list.indexOf(n), 1);
      n.parentNode = null;
    }
  }
  appendChild(n) {
    return this.insertBefore(n, null);
  }
  insertBefore(n, ref) {
    if (ref !== null && ref.parentNode !== this) throw new Error('insertBefore: not a child');
    this.ownerDocument.changes++;
    this._detach(n);
    const at = ref === null ? this.childNodes.length : this.childNodes.indexOf(ref);
    this.childNodes.splice(at, 0, n);
    n.parentNode = this;
    return n;
  }
  removeChild(n) {
    if (n.parentNode !== this) throw new Error('removeChild: not a child');
    this.ownerDocument.changes++;
    this._detach(n);
    return n;
  }
  replaceChild(n, old) {
    if (old.parentNode !== this) throw new Error('replaceChild: not a child');
    this.insertBefore(n, old);
    this.removeChild(old);
    return old;
  }
  addEventListener(type, f) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(f);
  }
  removeEventListener(type, f) {
    this.listeners.get(type)?.delete(f);
  }
  /** Fire an event of Type here, with Extra as its fields. */
  fire(type, extra = {}) {
    const event = { type, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, ...extra };
    for (const f of [...(this.listeners.get(type) ?? [])]) f(event);
    return event;
  }
  /** The element as HTML, attributes in the order set. */
  get html() {
    const attrs = [...this.attributes].map(([k, v]) => ` ${k}="${v.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('');
    return `<${this.tagName}${attrs}>${this.childNodes.map((c) => c.html).join('')}</${this.tagName}>`;
  }
  /** The first element below this one with Tag, depth first. */
  find(tag, n = 0) {
    const all = [];
    const walk = (e) => {
      for (const c of e.childNodes) {
        if (c instanceof Fake_Element) {
          if (c.tagName === tag) all.push(c);
          walk(c);
        }
      }
    };
    walk(this);
    return all[n];
  }
}
