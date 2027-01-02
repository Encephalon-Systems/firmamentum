// @ts-check
// Scalar types, as Ada declares them: integer ranges, modular types,
// enumerations, real ranges, Boolean, bounded strings, and subtypes with a
// predicate. A type is a frozen object that checks values; the values
// stay plain JavaScript values (a number, a string), so nothing is wrapped
// and nothing is slower to read.
//
// Every type has:
//   name          what messages call it
//   check(v)      v, when it belongs; else Constraint_Error
//   valid(v)      whether it belongs (never raises)
//   image(v)      v as text
// and the operations its kind has (below).

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { brand, is_type, narrows, set_copier, copier_of } from './brand.js';
import { freeze, is_safe_integer, is_integer, is_finite, same, own, set_own, matches, map_has, string_is_well_formed, code_points } from './primordials.js';

/**
 * @typedef {{ name: string, kind: string, check: (v: any) => any, valid: (v: any) => boolean,
 *             image: (v: any) => string }} Type
 */

const MIN = Number.MIN_SAFE_INTEGER;
const MAX = Number.MAX_SAFE_INTEGER;

/** @param {string} name */
function need_name(name) {
  if (typeof name !== 'string' || !matches(/^[A-Za-z][A-Za-z0-9_]*$/, name) || matches(/__|_$/, name)) {
    throw new Program_Error(`a type's name must be an Ada identifier, not ${shown(name)}`);
  }
}

/**
 * @param {string} name
 * @param {(v: any) => string | null} why   null when v belongs, else why not
 * @param {string} kind
 * @param {(v: any) => string} image
 * @param {object} ops
 */
function make_type(name, kind, why, image, ops) {
  const type = {
    name,
    kind,
    /** @param {any} v */
    check(v) {
      const reason = why(v);
      if (reason !== null) throw new Constraint_Error(`${name}: ${reason}`);
      return v;
    },
    /** @param {any} v */
    valid(v) {
      return why(v) === null;
    },
    /** @param {any} v */
    image(v) {
      return image(type.check(v));
    },
    ...ops,
  };
  return brand(freeze(type));
}

/**
 * Whether V is -0, which no type holds: it reads as 0 but is not the same
 * value, so two records that look equal would not be. Arithmetic here
 * gives 0 instead. @param {any} v
 */
const minus_zero = (v) => same(v, -0);
const NOT_MINUS_ZERO = '-0 is not a value: use 0';

// ------------------------------------------------------------- integers

/**
 * An integer type: whole numbers First .. Last, both safe integers. Its
 * arithmetic is checked: a result outside the type, or past what a
 * JavaScript number holds exactly, is Constraint_Error, as an overflow is
 * in Ada; division by zero is too.
 * @param {string} name
 * @param {number} first
 * @param {number} last
 */
export function range(name, first, last) {
  need_name(name);
  if (!is_safe_integer(first) || !is_safe_integer(last)) {
    throw new Program_Error(`${name}: the bounds must be safe integers`);
  }
  if (first > last) throw new Program_Error(`${name}: ${first} .. ${last} is an empty range`);
  first += 0;   //  a bound written -0 is 0
  last += 0;
  /** @param {any} v */
  const why = (v) =>
    typeof v !== 'number' ? `${shown(v)} is not a number`
    : !is_integer(v) ? `${shown(v)} is not a whole number`
    : v < first || v > last ? `${v} is outside ${first} .. ${last}`
    : minus_zero(v) ? NOT_MINUS_ZERO
    : null;
  // A result outside the type (bounds that are safe integers, so a result
  // too large to hold exactly is outside it too) is Constraint_Error.
  /** @param {number} r */
  const fits = (r) => {
    if (r < first || r > last) throw new Constraint_Error(`${name}: ${r} is outside ${first} .. ${last}`);
    return r;
  };
  /** @type {any} */
  let type;
  const ops = {
    first,
    last,
    /** @param {number} v */ in: (v) => why(v) === null,
    /** @param {number} a @param {number} b */ add: (a, b) => fits(type.check(a) + type.check(b)),
    /** @param {number} a @param {number} b */ sub: (a, b) => fits(type.check(a) - type.check(b)),
    /** @param {number} a @param {number} b */
    mul: (a, b) => {
      // Exactly, then the bounds: a product past them is outside however it rounds.
      return fits(Number(BigInt(type.check(a)) * BigInt(type.check(b))));
    },
    // Ada's "/": toward zero.
    /** @param {number} a @param {number} b */
    div: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      return fits(Math.trunc(type.check(a) / b) + 0);
    },
    // Ada's rem: the sign of the dividend; mod: the sign of the divisor.
    /** @param {number} a @param {number} b */
    rem: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      return fits(type.check(a) % b + 0);
    },
    /** @param {number} a @param {number} b */
    mod: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      const r = type.check(a) % b;
      return fits(r !== 0 && (r < 0) !== (b < 0) ? r + b : r + 0);
    },
    /** @param {number} a */ abs: (a) => fits(Math.abs(type.check(a))),
    /** @param {number} a */ neg: (a) => fits(-type.check(a) + 0),
    /** @param {number} a */ succ: (a) => fits(type.check(a) + 1),
    /** @param {number} a */ pred: (a) => fits(type.check(a) - 1),
    /** @param {number} a @param {number} b */ min: (a, b) => Math.min(type.check(a), type.check(b)),
    /** @param {number} a @param {number} b */ max: (a, b) => Math.max(type.check(a), type.check(b)),
    // Ada's 'Value: an optional sign, digits (an underscore between two),
    // spaces around it.
    /** @param {string} s */
    value: (s) => {
      if (typeof s !== 'string') throw new Constraint_Error(`${name}: 'Value takes a string`);
      const t = s.trim();
      if (!matches(/^[+-]?[0-9](_?[0-9])*$/, t)) throw new Constraint_Error(`${name}: ${shown(s)} is not a number`);
      // Too many digits to hold exactly is past the type's bounds too.
      return type.check(Number(t.replace(/_/g, '')) + 0);
    },
    // A subtype: a range inside this one.
    /** @param {string} sub_name @param {number} lo @param {number} hi */
    subtype: (sub_name, lo, hi) => {
      if (!(Number.isSafeInteger(lo) && Number.isSafeInteger(hi) && lo >= first && hi <= last)) {
        throw new Program_Error(`${sub_name}: ${lo} .. ${hi} is not inside ${name}`);
      }
      return range(sub_name, lo, hi);
    },
    // Each value, first to last (a for loop over the type).
    *values() {
      for (let v = first; v <= last; v++) yield v;
    },
  };
  type = make_type(name, 'range', why, (v) => String(v), ops);
  return type;
}

export const Integer = range('Integer', MIN, MAX);
export const Natural = range('Natural', 0, MAX);
export const Positive = range('Positive', 1, MAX);

// ------------------------------------------------------------- modular

/**
 * A modular type: 0 .. Modulus - 1, its arithmetic wrapping round, as an
 * unsigned integer's does. A modulus that is a power of two up to 2**32
 * gives the bit operations too.
 * @param {string} name
 * @param {number} modulus
 */
export function modular(name, modulus) {
  need_name(name);
  if (!is_safe_integer(modulus) || modulus < 1) throw new Program_Error(`${name}: the modulus must be a positive safe integer`);
  const m = BigInt(modulus);
  const bits = modulus <= 2 ** 32 && (modulus & (modulus - 1)) === 0 && modulus >= 2;
  /** @param {any} v */
  const why = (v) =>
    typeof v !== 'number' ? `${shown(v)} is not a number`
    : !is_integer(v) ? `${shown(v)} is not a whole number`
    : v < 0 || v >= modulus ? `${v} is outside 0 .. ${modulus - 1}`
    : minus_zero(v) ? NOT_MINUS_ZERO
    : null;
  /** @param {bigint} r */
  const wrap = (r) => Number(((r % m) + m) % m);
  /** @type {any} */
  let type;
  /** @param {string} op */
  const need_bits = (op) => {
    if (!bits) throw new Program_Error(`${name}: "${op}" needs a modulus that is a power of two up to 2**32`);
  };
  const ops = {
    first: 0,
    last: modulus - 1,
    modulus,
    /** @param {number} a @param {number} b */ add: (a, b) => wrap(BigInt(type.check(a)) + BigInt(type.check(b))),
    /** @param {number} a @param {number} b */ sub: (a, b) => wrap(BigInt(type.check(a)) - BigInt(type.check(b))),
    /** @param {number} a @param {number} b */ mul: (a, b) => wrap(BigInt(type.check(a)) * BigInt(type.check(b))),
    /** @param {number} a */ neg: (a) => wrap(-BigInt(type.check(a))),
    /** @param {number} a @param {number} b */
    div: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      return Math.floor(type.check(a) / b);
    },
    /** @param {number} a @param {number} b */
    mod: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      return type.check(a) % b;
    },
    /** @param {number} a @param {number} b */
    and: (a, b) => (need_bits('and'), Number((BigInt(type.check(a)) & BigInt(type.check(b))))),
    /** @param {number} a @param {number} b */
    or: (a, b) => (need_bits('or'), Number((BigInt(type.check(a)) | BigInt(type.check(b))))),
    /** @param {number} a @param {number} b */
    xor: (a, b) => (need_bits('xor'), Number((BigInt(type.check(a)) ^ BigInt(type.check(b))))),
    /** @param {number} a */
    not: (a) => (need_bits('not'), modulus - 1 - type.check(a)),
    /** @param {number} a @param {number} n */
    shift_left: (a, n) => {
      need_bits('shift_left');
      type.check(a);
      // Past 32 places every bit is gone: not worked out, as the number
      // it would make first could be larger than the memory there is.
      return Natural.check(n) > 32 ? 0 : wrap(BigInt(a) << BigInt(n));
    },
    /** @param {number} a @param {number} n */
    shift_right: (a, n) => (need_bits('shift_right'), Number(BigInt(type.check(a)) >> BigInt(Natural.check(n)))),
  };
  type = make_type(name, 'modular', why, (v) => String(v), ops);
  return type;
}

// ---------------------------------------------------------- enumerations

/**
 * An enumeration: its literals, in order. A value is the literal's string,
 * as declared ("Red"); each literal is also a property (Colour.Red). As in
 * Ada, literals differ in more than case.
 * @param {string} name
 * @param {string[]} literals
 */
export function enumeration(name, literals) {
  need_name(name);
  if (!Array.isArray(literals) || literals.length === 0) throw new Program_Error(`${name}: an enumeration needs literals`);
  const by_fold = new Map();
  literals.forEach((l, i) => {
    need_name(l);
    if (by_fold.has(l.toLowerCase())) throw new Program_Error(`${name}: ${l} is declared twice`);
    by_fold.set(l.toLowerCase(), i);
  });
  const list = Object.freeze([...literals]);
  const pos_of = new Map(list.map((l, i) => [l, i]));
  /** @param {any} v */
  const why = (v) => (typeof v === 'string' && map_has(pos_of, v) ? null : `${shown(v)} is not one of its literals`);
  /** @type {any} */
  let type;
  const ops = {
    first: list[0],
    last: list[list.length - 1],
    literals: list,
    /** @param {string} v */ pos: (v) => /** @type {number} */ (pos_of.get(type.check(v))),
    /** @param {number} p */
    val: (p) => {
      if (!Number.isInteger(p) || p < 0 || p >= list.length) throw new Constraint_Error(`${name}: no literal at ${shown(p)}`);
      return list[p];
    },
    /** @param {string} v */
    succ: (v) => {
      const p = /** @type {number} */ (pos_of.get(type.check(v)));
      if (p === list.length - 1) throw new Constraint_Error(`${name}: ${v} is the last`);
      return list[p + 1];
    },
    /** @param {string} v */
    pred: (v) => {
      const p = /** @type {number} */ (pos_of.get(type.check(v)));
      if (p === 0) throw new Constraint_Error(`${name}: ${v} is the first`);
      return list[p - 1];
    },
    // Ada's 'Value: any case, spaces around it.
    /** @param {string} s */
    value: (s) => {
      if (typeof s !== 'string') throw new Constraint_Error(`${name}: 'Value takes a string`);
      const p = by_fold.get(s.trim().toLowerCase());
      if (p === undefined) throw new Constraint_Error(`${name}: ${shown(s)} is not one of its literals`);
      return list[p];
    },
    /** @param {string} a @param {string} b */ less: (a, b) => type.pos(a) < type.pos(b),
    *values() {
      yield* list;
    },
  };
  const literal_props = Object.fromEntries(list.map((l) => [l, l]));
  for (const l of list) {
    if (l in ops || ['name', 'kind', 'check', 'valid', 'image'].includes(l)) {
      throw new Program_Error(`${name}: a literal cannot be called ${l}`);
    }
  }
  type = make_type(name, 'enumeration', why, (v) => v, { ...ops, ...literal_props });
  return type;
}

export const Boolean = make_type(
  'Boolean',
  'boolean',
  (v) => (typeof v === 'boolean' ? null : `${shown(v)} is not true or false`),
  (v) => String(v),
  { first: false, last: true },
);

// ------------------------------------------------------------------ reals

/**
 * A real type: finite numbers First .. Last. NaN and the infinities never
 * belong, and arithmetic that would make one is Constraint_Error.
 * @param {string} name
 * @param {number} first
 * @param {number} last
 */
export function real(name, first, last) {
  need_name(name);
  if (!is_finite(first) || !is_finite(last) || first > last) {
    throw new Program_Error(`${name}: the bounds must be finite, the first no greater than the last`);
  }
  first += 0;   //  a bound written -0 is 0
  last += 0;
  /** @param {any} v */
  const why = (v) =>
    typeof v !== 'number' ? `${shown(v)} is not a number`
    : !is_finite(v) ? `${v} is not a finite number`
    : v < first || v > last ? `${v} is outside ${first} .. ${last}`
    : minus_zero(v) ? NOT_MINUS_ZERO
    : null;
  /** @type {any} */
  let type;
  /** @param {number} r */
  const fits = (r) => type.check(r + 0);
  const ops = {
    first,
    last,
    /** @param {number} a @param {number} b */ add: (a, b) => fits(type.check(a) + type.check(b)),
    /** @param {number} a @param {number} b */ sub: (a, b) => fits(type.check(a) - type.check(b)),
    /** @param {number} a @param {number} b */ mul: (a, b) => fits(type.check(a) * type.check(b)),
    /** @param {number} a @param {number} b */
    div: (a, b) => {
      if (type.check(b) === 0) throw new Constraint_Error(`${name}: division by zero`);
      return fits(type.check(a) / b);
    },
  };
  type = make_type(name, 'real', why, (v) => String(v), ops);
  return type;
}

export const Float = real('Float', -Number.MAX_VALUE, Number.MAX_VALUE);

// ---------------------------------------------------------------- strings

/**
 * A string type: well-formed Unicode (no lone surrogates), its length in
 * characters (code points, not UTF-16 units) within Min .. Max, and, when
 * given, matching Pattern (which must match the whole string).
 * @param {string} name
 * @param {{ min?: number, max?: number, pattern?: RegExp }} [limits]
 */
export function string_type(name, limits = {}) {
  need_name(name);
  const min = limits.min ?? 0;
  const max = limits.max ?? MAX;
  if (!is_safe_integer(min) || !is_safe_integer(max) || min < 0 || min > max) {
    throw new Program_Error(`${name}: the lengths make no sense`);
  }
  const pattern = limits.pattern;
  if (pattern !== undefined && !(pattern instanceof RegExp)) throw new Program_Error(`${name}: the pattern must be a RegExp`);
  // With the m flag ^ and $ match at each line, so one good line would pass
  // the whole string: there its ends are where no character is before or after.
  const [start, end] = pattern?.multiline ? ['(?<![^])', '(?![^])'] : ['^', '$'];
  const whole = pattern ? new RegExp(`${start}(?:${pattern.source})${end}`, pattern.flags.replace(/[gy]/g, '')) : null;
  /** @param {any} v */
  const why = (v) => {
    if (typeof v !== 'string') return `${shown(v)} is not a string`;
    if (!string_is_well_formed(v)) return 'the string is not well-formed Unicode (a lone surrogate)';
    if (v.length > 2 * max) {
      // Too long whatever its characters (each is one or two code units).
      return `longer than ${max} characters`;
    }
    const n = code_points(v);
    if (n > max) return `longer than ${max} characters`;
    if (n < min) return `shorter than ${min} characters`;
    if (whole && !matches(whole, v)) return `${shown(v)} does not match ${pattern}`;
    return null;
  };
  return make_type(name, 'string', why, (v) => v, {
    min,
    max,
    /** @param {string} v */ length: (v) => [...v].length,
  });
}

export const String_Type = string_type('String');

// -------------------------------------------------------------- predicates

/**
 * A subtype of Base whose values also satisfy Predicate (Ada 2012's
 * Dynamic_Predicate). The predicate must return exactly true or false.
 * Base's operations come with it: those that make a value of the type
 * (make, with, append, value...) check the predicate too, while arithmetic
 * is the base's, as in Ada, its result checked where it is used.
 * @param {string} name
 * @param {Type} base
 * @param {(v: any) => boolean} predicate
 * @param {string} [says]   what the predicate asks, for messages
 */
export function subtype(name, base, predicate, says = 'its predicate') {
  need_name(name);
  if (!is_type(base)) throw new Program_Error(`${name}: the base must be a type Firmamentum made`);
  if (typeof predicate !== 'function') throw new Program_Error(`${name}: the predicate must be a function`);
  /** @param {any} v */
  const why = (v) => {
    if (!base.valid(v)) {
      try {
        base.check(v);
      } catch (e) {
        return /** @type {Error} */ (e).message;
      }
    }
    const verdict = predicate(v);
    if (verdict === true) return null;
    if (verdict === false) return `${shown(v)} does not satisfy ${says}`;
    throw new Program_Error(`${name}: the predicate returned ${typeof verdict}, not true or false`);
  };
  const { name: _n, kind: _k, check: _c, valid: _v, image: _i, ...ops } = /** @type {any} */ (base);
  /** @type {any} */
  let type;
  for (const op of MAKERS) {
    const of_base = own(ops, op);
    if (of_base !== undefined) set_own(ops, op, (/** @type {any[]} */ ...args) => type.check(of_base(...args)));
  }
  if (own(ops, 'in') !== undefined) ops.in = (/** @type {any} */ v) => type.valid(v);
  const { values, subtype: narrower } = ops;
  if (values !== undefined) {
    ops.values = function* () {
      for (const v of values()) if (type.valid(v)) yield v;
    };
  }
  if (narrower !== undefined) {
    ops.subtype = (/** @type {string} */ sub_name, /** @type {number} */ lo, /** @type {number} */ hi) =>
      subtype(sub_name, narrower(sub_name, lo, hi), predicate, says);
  }
  type = make_type(name, base.kind, why, (v) => base.image(v), ops);
  narrows(type, base);
  const copy = copier_of(base);
  if (copy !== undefined) set_copier(type, copy);
  return type;
}

// The operations whose result is a new value of the type itself.
const MAKERS = ['value', 'make', 'with', 'filled', 'append', 'remove_at', 'replace_at'];
