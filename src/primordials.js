// @ts-check
// Firmamentum's own copies of the built-ins its checks rely on, taken when
// it loads (as Node keeps its "primordials"). Code that replaces
// Array.prototype.map, RegExp.prototype.exec, Set.prototype.has or
// Object.freeze afterwards cannot change what those checks decide.
//
// A script that ran BEFORE Firmamentum loaded could have replaced them
// already: load Firmamentum first, and call lock_builtins() (below) to
// stop anything later from changing them at all.
//
// The checks also avoid what looks a built-in up each time it runs:
// for...of and spreading (the array iterator), regular expressions' test
// and replace (which look up exec), and the in operator (which reads the
// prototype chain, where a polluted property would be found).

const { apply, ownKeys, defineProperty: reflect_define } = Reflect;

/** A method, callable with its receiver first: string_slice(s, 0, 3). */
const uncurry = (/** @type {Function} */ f) => (/** @type {any} */ self, /** @type {any[]} */ ...args) => apply(f, self, args);

export const freeze = Object.freeze;
export const is_frozen = Object.isFrozen;
export const get_prototype = Object.getPrototypeOf;
export const own_descriptor = Object.getOwnPropertyDescriptor;
export const has_own = Object.hasOwn;
export const object_create = Object.create;
export const define_property = Object.defineProperty;
export const own_keys = ownKeys;
export const reflect_apply = apply;
export const is_array = Array.isArray;
export const same = Object.is;
export const OBJECT_PROTOTYPE = Object.prototype;
export const ARRAY_PROTOTYPE = Array.prototype;

export const is_safe_integer = Number.isSafeInteger;
export const is_integer = Number.isInteger;
export const is_finite = Number.isFinite;
export const json_stringify = JSON.stringify;
export const from_char_code = String.fromCharCode;
export const to_number = Number;
export const date_utc = Date.UTC;
export const date_get_time = uncurry(Date.prototype.getTime);
export const date_set_utc_full_year = uncurry(Date.prototype.setUTCFullYear);

export const string_slice = uncurry(String.prototype.slice);
export const string_char_code_at = uncurry(String.prototype.charCodeAt);
export const string_is_well_formed = uncurry(String.prototype.isWellFormed);
export const regexp_exec = uncurry(RegExp.prototype.exec);
export const set_has = uncurry(Set.prototype.has);
export const map_get = uncurry(Map.prototype.get);
export const map_has = uncurry(Map.prototype.has);
export const map_set = uncurry(Map.prototype.set);
export const set_add = uncurry(Set.prototype.add);
export const array_sort = uncurry(Array.prototype.sort);
export const array_join = uncurry(Array.prototype.join);
export const math_floor = Math.floor;
export const math_ceil = Math.ceil;
export const math_max = Math.max;
export const math_min = Math.min;
/** The getter of an accessor property, callable with its receiver first. @param {object} proto @param {string} name */
export const getter = (proto, name) => uncurry(/** @type {Function} */ (/** @type {PropertyDescriptor} */ (Object.getOwnPropertyDescriptor(proto, name)).get));
export const weak_set_has = uncurry(WeakSet.prototype.has);
export const weak_set_add = uncurry(WeakSet.prototype.add);
export const weak_map_get = uncurry(WeakMap.prototype.get);
export const weak_map_set = uncurry(WeakMap.prototype.set);
export const weak_map_has = uncurry(WeakMap.prototype.has);

/** Whether RE matches S, by the built-in exec (RE must not be global). @param {RegExp} re @param {string} s */
export function matches(re, s) {
  return regexp_exec(re, s) !== null;
}

/** Whether V is a plain object: made by {} or Object.create(null), not an array or a class's. @param {any} v */
export function is_plain(v) {
  if (v === null || typeof v !== 'object' || is_array(v)) return false;
  const proto = get_prototype(v);
  return proto === OBJECT_PROTOTYPE || proto === null;
}

/** O's own property Key, or undefined: never one inherited (a polluted prototype's). @param {any} o @param {PropertyKey} key */
export function own(o, key) {
  return o !== null && o !== undefined && has_own(o, key) ? o[key] : undefined;
}

/**
 * Set O's own property Key to V as a plain data property. Unlike o[key] = v
 * it calls no setter a tampered prototype (Object.prototype, Array.prototype)
 * may hold for that key. @param {object} o @param {PropertyKey} key @param {any} v
 */
export function set_own(o, key, v) {
  define_property(o, key, { value: v, writable: true, enumerable: true, configurable: true });
}

/** Add V at the end of LIST, past any tampered setter. @param {any[]} list @param {any} v */
export function push_own(list, v) {
  set_own(list, list.length, v);
}

/** The elements of LIST from FIRST to before LAST, without its iterator or slice. @param {any[]} list @param {number} first @param {number} last */
export function copy_part(list, first, last) {
  /** @type {any[]} */
  const out = [];
  for (let i = first; i < last; i++) push_own(out, list[i]);
  return out;
}

/** S with ASCII capitals made small, nothing else changed. @param {string} s */
export function ascii_lower(s) {
  let out = '';
  for (let i = 0; s[i] !== undefined; i++) {
    const c = string_char_code_at(s, i);
    out += c >= 65 && c <= 90 ? from_char_code(c + 32) : s[i];
  }
  return out;
}

/** The number of characters (code points) in a well-formed S. @param {string} s */
export function code_points(s) {
  let n = 0;
  for (let i = 0; s[i] !== undefined; i++) {
    const c = string_char_code_at(s, i);
    if (c < 0xdc00 || c > 0xdfff) n++;   //  a low surrogate finishes the character before it
  }
  return n;
}

/**
 * S cut to at most MOST UTF-16 units and made well-formed Unicode: a
 * character the cut would halve is left out, and a lone surrogate S held
 * already becomes U+FFFD. So what is cut short is always a string a type
 * accepts. @param {string} s @param {number} most
 */
export function cut_short(s, most) {
  let out = '';
  for (let i = 0; i < most && s[i] !== undefined; i++) {
    const c = string_char_code_at(s, i);
    if (c < 0xd800 || c > 0xdfff) {
      out += s[i];
      continue;
    }
    const d = string_char_code_at(s, i + 1);   //  past the end it is NaN, in no range
    if (c <= 0xdbff && d >= 0xdc00 && d <= 0xdfff) {
      if (i + 1 < most) out += s[i] + s[i + 1];
      i++;
    } else {
      out += '\ufffd';
    }
  }
  return out;
}

// ------------------------------------------------------------- lockdown

let locked = false;

/**
 * Freeze the built-ins for the whole page, so no code that runs later can
 * replace a method or pollute a prototype. Call it once, early, after any
 * polyfills: code that changes a built-in after this fails instead. In
 * strict code (every module) an assignment that would shadow a frozen
 * built-in, such as obj.toString = ..., throws: define such properties
 * with Object.defineProperty instead.
 */
export function lock_builtins() {
  if (locked) return;
  const g = /** @type {any} */ (globalThis);
  const names = [
    'Object', 'Function', 'Array', 'String', 'Number', 'Boolean', 'Symbol', 'BigInt', 'RegExp', 'Date', 'Math',
    'JSON', 'Reflect', 'Promise', 'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'Error', 'TypeError',
    'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError', 'ArrayBuffer',
    'DataView', 'Intl', 'Proxy', 'Atomics', 'SharedArrayBuffer', 'Uint8Array', 'Int8Array', 'Uint16Array',
    'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array', 'Float64Array', 'BigInt64Array', 'BigUint64Array',
    'Uint8ClampedArray',
    // The web's own, which fetching and routing read addresses and replies with.
    'URL', 'URLSearchParams', 'TextDecoder', 'TextEncoder', 'AbortController', 'AbortSignal',
  ];
  // Global functions, which have no prototype to freeze: only their names are fixed.
  const functions = ['decodeURIComponent', 'encodeURIComponent', 'decodeURI', 'encodeURI', 'parseInt', 'parseFloat', 'isNaN', 'isFinite'];
  // The override mistake: a property inherited from a frozen prototype
  // cannot be assigned on an instance either (err.name = 'X' fails), which
  // breaks ordinary code. As SES does, the properties code commonly sets on
  // its own objects become accessors first: assigning one on an instance
  // makes the instance's own property; on the prototype itself, refused.
  /** @param {any} proto @param {PropertyKey} key */
  const tame = (proto, key) => {
    const d = own_descriptor(proto, key);
    if (d === undefined || !has_own(d, 'value') || !d.configurable) return;
    const value = d.value;
    reflect_define(proto, key, {
      get() {
        return value;
      },
      /** @param {any} v */
      set(v) {
        // On the prototype itself this throws: it is frozen.
        // (Had the object a property of its own, the assignment would not
        // have come here.)
        define_property(this, key, { value: v, writable: true, enumerable: true, configurable: true });
      },
      enumerable: d.enumerable,
    });   //  made unconfigurable when the prototype is frozen, below
  };
  // (This runs once, first thing, so it may walk lists as JavaScript
  // ordinarily does.)
  for (const key of own_keys(OBJECT_PROTOTYPE)) tame(OBJECT_PROTOTYPE, key);
  for (const e of ['Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError', 'EvalError', 'URIError', 'AggregateError']) {
    for (const key of ['name', 'message', 'constructor', 'toString']) tame(g[e].prototype, key);
  }
  tame(Function.prototype, 'toString');
  tame(Function.prototype, 'constructor');
  for (const name of names) {
    const proto = g[name]?.prototype;   //  a name this host lacks has none
    if (proto) {
      tame(proto, 'constructor');
      tame(proto, Symbol.toStringTag);
    }
  }

  /** @type {Set<any>} */
  const seen = new Set();
  /** @param {any} v */
  const harden = (v) => {
    if ((typeof v !== 'object' && typeof v !== 'function') || v === null || seen.has(v)) return;
    seen.add(v);
    freeze(v);
    harden(get_prototype(v));
    for (const key of own_keys(v)) {
      // An own key always has a descriptor on these ordinary objects.
      const d = /** @type {PropertyDescriptor} */ (own_descriptor(v, key));
      if (has_own(d, 'value')) harden(d.value);
      if (has_own(d, 'get')) harden(d.get);
      if (has_own(d, 'set')) harden(d.set);
    }
  };
  for (const name of names) if (g[name] !== undefined) harden(g[name]);
  // Prototypes reached only from instances.
  const generator = function* () {};
  const later = async function () {};
  harden(get_prototype(generator));
  harden(get_prototype(generator()));   //  the generator object's chain
  harden(get_prototype(later));
  harden(later());                      //  a promise, and so Promise.prototype's chain
  harden(get_prototype([][Symbol.iterator]()));
  harden(get_prototype(new Map()[Symbol.iterator]()));
  harden(get_prototype(new Set()[Symbol.iterator]()));
  harden(get_prototype(''[Symbol.iterator]()));
  harden(get_prototype(/x/[Symbol.matchAll]('')));
  // The global names themselves cannot be pointed elsewhere.
  for (const name of [...names, ...functions]) {
    const d = own_descriptor(g, name);
    if (d?.configurable) reflect_define(g, name, { ...d, writable: false, configurable: false });
  }
  locked = true;
}

/** Whether lock_builtins has run. */
export function builtins_locked() {
  return locked;
}
