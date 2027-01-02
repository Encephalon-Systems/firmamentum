// @ts-check
import { weak_set_add, weak_set_has, weak_map_get, weak_map_set } from './primordials.js';
// Which objects are types. Only a type Firmamentum made is one: an object
// that merely has check and valid methods is not, so a hand-made "type"
// that waves everything through cannot stand in for a real one.
//
// (Two copies of Firmamentum loaded from two addresses do not know each
// other's types; load it once.)

/** @type {WeakSet<object>} */
const TYPES = new WeakSet();
// Through private copies of WeakSet's methods: replacing them later
// cannot make a fake type pass.

/**
 * @template {object} T
 * @param {T} t
 * @returns {T}
 */
export function brand(t) {
  weak_set_add(TYPES, t);
  return t;
}

/** Whether T is a type Firmamentum made. @param {unknown} t */
export function is_type(t) {
  return t !== null && typeof t === 'object' && weak_set_has(TYPES, t);
}

/** What each subtype narrows. @type {WeakMap<object, object>} */
const BASES = new WeakMap();

/** Keep that SUB is a subtype of BASE. @param {object} sub @param {object} base */
export function narrows(sub, base) {
  weak_map_set(BASES, sub, base);
}

/** Whether type T is BASE, or a subtype of it at any remove. @param {any} t @param {object} base */
export function is_or_narrows(t, base) {
  for (let at = t; at !== undefined; at = weak_map_get(BASES, at)) if (at === base) return true;
  return false;
}

/**
 * How to copy a value of each type that holds arrays, which alone can
 * change after they are made; a type not here needs no copies.
 * @type {WeakMap<object, (v: any) => any>}
 */
const COPIERS = new WeakMap();

/** @param {object} t @param {(v: any) => any} copy */
export function set_copier(t, copy) {
  weak_map_set(COPIERS, t, copy);
}

/** The copier of type T, or undefined when its values never change. @param {object} t @returns {((v: any) => any) | undefined} */
export function copier_of(t) {
  return weak_map_get(COPIERS, t);
}
