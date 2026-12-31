// @ts-check
import { json_stringify, string_slice, is_array } from './primordials.js';
// The errors Firmamentum raises, named as Ada names its exceptions, so a
// failure says which kind of rule was broken.
//
//   Constraint_Error  a value outside its type: out of range, the wrong
//                     kind, a missing or unknown field, an index past the
//                     bounds. Always checked, as Ada checks them.
//   Assertion_Error   a contract that does not hold: a precondition, a
//                     postcondition, an invariant, an assertion. Checked
//                     while contracts are on (see contracts.js).
//   Program_Error     Firmamentum used wrongly: a type declared with bounds
//                     that make no sense, say.

export class Constraint_Error extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
  }
}

export class Assertion_Error extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
  }
}

export class Program_Error extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
  }
}

// Each name is on its prototype, not set on each error: with the built-ins
// locked (lock_builtins), assigning name would meet Error.prototype's
// frozen name and fail.
for (const E of [Constraint_Error, Assertion_Error, Program_Error]) {
  Object.defineProperty(E.prototype, 'name', { value: E.name });   //  not writable, enumerable or configurable
  Object.freeze(E.prototype);
  Object.freeze(E);
}

/**
 * A value as an error message shows it: short, and never running the
 * value's own code (a hostile toString).
 * @param {unknown} v
 * @returns {string}
 */
export function shown(v) {
  switch (typeof v) {
    case 'string':
      return json_stringify(v.length > 40 ? string_slice(v, 0, 40) + '…' : v);
    case 'number':
    case 'boolean':
    case 'undefined':
      return '' + v;
    case 'bigint':
      return v + 'n';
    case 'symbol':
      return 'a symbol';
    case 'function':
      return 'a function';
    default:
      if (v === null) return 'null';
      if (is_array(v)) return 'an array';
      return 'an object';
  }
}
