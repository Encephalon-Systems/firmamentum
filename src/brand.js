// @ts-check
import { weak_set_add, weak_set_has } from './primordials.js';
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
