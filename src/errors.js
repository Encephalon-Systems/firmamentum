// @ts-check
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
    this.name = 'Constraint_Error';
  }
}

export class Assertion_Error extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'Assertion_Error';
  }
}

export class Program_Error extends Error {
  /** @param {string} message */
  constructor(message) {
    super(message);
    this.name = 'Program_Error';
  }
}

for (const E of [Constraint_Error, Assertion_Error, Program_Error]) {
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
      return JSON.stringify(v.length > 40 ? v.slice(0, 40) + '…' : v);
    case 'number':
    case 'boolean':
    case 'undefined':
      return String(v);
    case 'bigint':
      return v + 'n';
    case 'symbol':
      return 'a symbol';
    case 'function':
      return 'a function';
    default:
      if (v === null) return 'null';
      if (Array.isArray(v)) return 'an array';
      return 'an object';
  }
}
