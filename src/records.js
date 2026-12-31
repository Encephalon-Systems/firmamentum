// @ts-check
// Records and arrays, as Ada declares them.
//
// A record type names its fields and each field's type. A value is a
// frozen plain object holding exactly those fields: a missing field, an
// unknown one or a value of the wrong type is Constraint_Error, and
// nothing can be added or changed afterwards. A change makes a new value
// (Ada 2022's delta aggregate, (R with delta X => 1)), checked again,
// invariant and all.
//
// An array type has an index type (a range or an enumeration) and an
// element type. A value holds one element for each index; reading or
// writing outside the bounds is Constraint_Error, and so is storing an
// element of the wrong type.

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { contracts_enabled } from './contracts.js';
import { brand, is_type } from './brand.js';

/** @typedef {import('./scalars.js').Type} Type */

/** @param {string} name */
function need_name(name) {
  if (typeof name !== 'string' || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name) || /__|_$/.test(name)) {
    throw new Program_Error(`a type's name must be an Ada identifier, not ${shown(name)}`);
  }
}

/** @param {any} v */
function is_plain(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

/**
 * A record type. Each field is a type, or { type, default } for a field
 * that may be left out. The invariant, when given, must hold of every
 * value (Ada's Type_Invariant); it is checked while contracts are on.
 * @param {string} name
 * @param {Record<string, Type | { type: Type, default: any }>} fields
 * @param {{ invariant?: (r: any) => boolean }} [aspects]
 */
export function record(name, fields, aspects = {}) {
  need_name(name);
  if (!is_plain(fields)) throw new Program_Error(`${name}: the fields must be a plain object`);
  for (const key of Object.keys(aspects)) {
    if (key !== 'invariant') throw new Program_Error(`${name}: no aspect ${key}`);
  }
  const invariant = aspects.invariant;
  if (invariant !== undefined && typeof invariant !== 'function') throw new Program_Error(`${name}: the invariant must be a function`);

  /** @type {Map<string, { type: Type, has_default: boolean, default: any }>} */
  const spec = new Map();
  for (const [field, t] of Object.entries(fields)) {
    need_name(field);
    if (is_type(t)) {
      spec.set(field, { type: /** @type {Type} */ (t), has_default: false, default: undefined });
    } else if (is_plain(t) && is_type(/** @type {any} */ (t).type) && 'default' in /** @type {any} */ (t)) {
      const d = /** @type {any} */ (t);
      try {
        d.type.check(d.default);
      } catch (e) {
        throw new Program_Error(`${name}.${field}: the default is not a ${d.type.name}`);
      }
      spec.set(field, { type: d.type, has_default: true, default: d.default });
    } else {
      throw new Program_Error(`${name}.${field}: not a type`);
    }
  }
  const field_names = Object.freeze([...spec.keys()]);

  /**
   * Why V is not a value of this type, or null.
   * @param {any} v
   * @param {boolean} [frozen]  whether it must be frozen (a value made here)
   * @returns {string | null}
   */
  function why(v, frozen = true) {
    if (!is_plain(v)) return `${shown(v)} is not a record`;
    if (frozen && !Object.isFrozen(v)) return 'not a value made by the type (it is not frozen)';
    for (const key of Reflect.ownKeys(v)) {
      if (typeof key !== 'string' || !spec.has(key)) return `no field ${String(key)}`;
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (!d || !('value' in d)) return `${key} is a getter, not a field`;
    }
    for (const [field, s] of spec) {
      if (!Object.hasOwn(v, field)) return `${field} is missing`;
      if (!s.type.valid(v[field])) {
        try {
          s.type.check(v[field]);
        } catch (e) {
          return `${field}: ${/** @type {Error} */ (e).message}`;
        }
      }
    }
    if (invariant && contracts_enabled()) {
      const verdict = invariant(v);
      if (verdict === false) return 'its invariant does not hold';
      if (verdict !== true) throw new Program_Error(`${name}: the invariant returned ${typeof verdict}, not true or false`);
    }
    return null;
  }

  /** @param {any} given */
  function make(given) {
    if (!is_plain(given)) throw new Constraint_Error(`${name}: ${shown(given)} is not a record aggregate`);
    /** @type {Record<string, any>} */
    const out = Object.create(Object.prototype);
    for (const key of Reflect.ownKeys(given)) {
      if (typeof key !== 'string' || !spec.has(key)) throw new Constraint_Error(`${name}: no field ${String(key)}`);
    }
    for (const [field, s] of spec) {
      if (Object.hasOwn(given, field)) out[field] = given[field];
      else if (s.has_default) out[field] = s.default;
      else throw new Constraint_Error(`${name}: ${field} is missing`);
    }
    Object.freeze(out);
    const reason = why(out);
    if (reason !== null) throw new Constraint_Error(`${name}: ${reason}`);
    return out;
  }

  const type = {
    name,
    kind: 'record',
    fields: field_names,
    /** The type of a field. @param {string} f */
    field_type(f) {
      const s = spec.get(f);
      if (!s) throw new Program_Error(`${name}: no field ${shown(f)}`);
      return s.type;
    },
    /** @param {any} v */
    check(v) {
      const reason = why(v);
      if (reason !== null) throw new Constraint_Error(`${name}: ${reason}`);
      return v;
    },
    /** @param {any} v */
    valid: (v) => why(v) === null,
    /** @param {any} v */
    image(v) {
      type.check(v);
      return `(${field_names.map((f) => `${f} => ${/** @type {any} */ (spec.get(f)).type.image(v[f])}`).join(', ')})`;
    },
    make,
    // (R with delta ...): a new value, R's fields with these changed.
    /** @param {any} r @param {Record<string, any>} changes */
    with(r, changes) {
      type.check(r);
      if (!is_plain(changes)) throw new Constraint_Error(`${name}: the changes must be a record aggregate`);
      for (const key of Reflect.ownKeys(changes)) {
        if (typeof key !== 'string' || !spec.has(key)) throw new Constraint_Error(`${name}: no field ${String(key)}`);
      }
      return make({ ...r, ...changes });
    },
    /** @param {any} a @param {any} b */
    equal(a, b) {
      type.check(a);
      type.check(b);
      return field_names.every((f) => {
        const t = /** @type {any} */ (spec.get(f)).type;
        return typeof t.equal === 'function' ? t.equal(a[f], b[f]) : Object.is(a[f], b[f]);
      });
    },
  };
  return brand(Object.freeze(type));
}

// ------------------------------------------------------------------ arrays

/**
 * An array type: Index a range or an enumeration type, Element any type.
 * @param {string} name
 * @param {any} index
 * @param {Type} element
 */
export function array_type(name, index, element) {
  need_name(name);
  if (!is_type(index) || !['range', 'enumeration'].includes(index.kind)) {
    throw new Program_Error(`${name}: the index must be a range or an enumeration type`);
  }
  if (!is_type(element)) throw new Program_Error(`${name}: the element must be a type`);
  const length = index.kind === 'range' ? index.last - index.first + 1 : index.literals.length;
  if (!Number.isSafeInteger(length) || length > 2 ** 24) {
    throw new Program_Error(`${name}: ${index.name} has too many values for an array (at most 2**24)`);
  }
  /** @param {any} i */
  const slot = (i) => {
    if (!index.valid(i)) throw new Constraint_Error(`${name}: index ${shown(i)} is outside ${index.first} .. ${index.last}`);
    return index.kind === 'range' ? i - index.first : index.pos(i);
  };
  /** @param {number} s */
  const index_at = (s) => (index.kind === 'range' ? index.first + s : index.val(s));

  // The elements live in a private list each value alone reaches.
  /** @type {WeakMap<object, any[]>} */
  const store = new WeakMap();
  /** @type {WeakSet<object>} */
  const constants = new WeakSet();

  /** @param {any} a */
  const items = (a) => {
    const got = store.get(a);
    if (!got) throw new Constraint_Error(`${name}: ${shown(a)} is not a value of this type`);
    return got;
  };

  const proto = Object.freeze({
    /** @param {any} i */
    get(i) {
      return items(this)[slot(i)];
    },
    /** @param {any} i @param {any} v */
    set(i, v) {
      const list = items(this);
      if (constants.has(this)) throw new Constraint_Error(`${name}: a constant cannot change`);
      const s = slot(i);
      list[s] = element.check(v);
    },
    get first() {
      return index.first;
    },
    get last() {
      return index.last;
    },
    get length() {
      return length;
    },
    *[Symbol.iterator]() {
      yield* items(this);
    },
    *entries() {
      const list = items(this);
      for (let s = 0; s < list.length; s++) yield [index_at(s), list[s]];
    },
    to_list() {
      return Object.freeze([...items(this)]);
    },
  });

  /**
   * @param {any[]} list
   * @param {boolean} constant
   */
  function build(list, constant) {
    const a = Object.create(proto);
    Object.freeze(a);
    store.set(a, list);
    if (constant) constants.add(a);
    return a;
  }

  const type = {
    name,
    kind: 'array',
    index,
    element,
    length,
    // A value from a list of every element, first index first.
    /** @param {any[]} list @param {{ constant?: boolean }} [opts] */
    make(list, opts = {}) {
      if (!Array.isArray(list)) throw new Constraint_Error(`${name}: ${shown(list)} is not a list`);
      if (list.length !== length) throw new Constraint_Error(`${name}: ${list.length} elements given, ${length} needed`);
      const copy = new Array(length);
      for (let s = 0; s < length; s++) {
        if (!(s in list)) throw new Constraint_Error(`${name}: element ${s} is missing (a hole)`);
        try {
          copy[s] = element.check(list[s]);
        } catch (e) {
          throw new Constraint_Error(`${name} (${index_at(s)}): ${/** @type {Error} */ (e).message}`);
        }
      }
      return build(copy, opts.constant === true);
    },
    // (others => V)
    /** @param {any} v @param {{ constant?: boolean }} [opts] */
    filled(v, opts = {}) {
      element.check(v);
      return build(new Array(length).fill(v), opts.constant === true);
    },
    /** @param {any} v */
    check(v) {
      items(v);
      return v;
    },
    /** @param {any} v */
    valid: (v) => v !== null && typeof v === 'object' && store.has(v),
    /** @param {any} v */
    image: (v) => `(${[...items(v)].map((e) => element.image(e)).join(', ')})`,
    /** @param {any} a @param {any} b */
    equal(a, b) {
      const x = items(a);
      const y = items(b);
      return x.every((e, s) =>
        typeof (/** @type {any} */ (element)).equal === 'function' ? /** @type {any} */ (element).equal(e, y[s]) : Object.is(e, y[s]));
    },
    /** @param {any} a */
    is_constant: (a) => (items(a), constants.has(a)),
  };
  return brand(Object.freeze(type));
}

// ------------------------------------------------------------------- lists

/**
 * A list type: a frozen JavaScript array of elements of one type, at most
 * Max of them (Ada's bounded vectors). A value reads as any array does
 * (map, for of, length) and never changes; a change makes a new list,
 * checked again. A list made elsewhere is accepted only if it is frozen,
 * an ordinary array with no holes and nothing but its elements, each of
 * the element type.
 * @param {string} name
 * @param {Type} element
 * @param {{ max?: number }} [limits]
 */
export function list_type(name, element, limits = {}) {
  need_name(name);
  if (!is_type(element)) throw new Program_Error(`${name}: the element must be a type`);
  const max = limits.max ?? 2 ** 24;
  if (!Number.isSafeInteger(max) || max < 0) throw new Program_Error(`${name}: max must be a natural number`);

  /** @param {any} v @returns {string | null} */
  function why(v) {
    if (!Array.isArray(v) || Object.getPrototypeOf(v) !== Array.prototype) return `${shown(v)} is not a list`;
    if (!Object.isFrozen(v)) return 'the list is not frozen';
    if (v.length > max) return `${v.length} elements, more than ${max}`;
    const keys = Reflect.ownKeys(v);
    if (keys.length !== v.length + 1) return 'the list has holes or extra properties';
    for (let i = 0; i < v.length; i++) {
      const d = Object.getOwnPropertyDescriptor(v, i);
      if (!d || !('value' in d)) return `element ${i} is missing or a getter`;
      if (!element.valid(d.value)) {
        try {
          element.check(d.value);
        } catch (e) {
          return `element ${i}: ${/** @type {Error} */ (e).message}`;
        }
      }
    }
    return null;
  }

  /** @param {any} v */
  const check = (v) => {
    const reason = why(v);
    if (reason !== null) throw new Constraint_Error(`${name}: ${reason}`);
    return v;
  };

  /** @param {any[]} given */
  const make = (given) => {
    if (!Array.isArray(given)) throw new Constraint_Error(`${name}: ${shown(given)} is not a list`);
    const copy = [];
    for (let i = 0; i < given.length; i++) {
      if (!(i in given)) throw new Constraint_Error(`${name}: element ${i} is missing (a hole)`);
      copy.push(given[i]);
    }
    return check(Object.freeze(copy));
  };

  const type = {
    name,
    kind: 'list',
    element,
    max,
    check,
    /** @param {any} v */
    valid: (v) => why(v) === null,
    /** @param {any} v */
    image: (v) => `[${check(v).map((/** @type {any} */ e) => element.image(e)).join(', ')}]`,
    make,
    empty: Object.freeze([]),
    /** A new list, Items added at the end. @param {any[]} l @param {...any} items */
    append: (l, ...items) => make([...check(l), ...items]),
    /** A new list without the element at I. @param {any[]} l @param {number} i */
    remove_at: (l, i) => {
      check(l);
      if (!Number.isInteger(i) || i < 0 || i >= l.length) throw new Constraint_Error(`${name}: no element ${shown(i)}`);
      return make([...l.slice(0, i), ...l.slice(i + 1)]);
    },
    /** A new list, the element at I replaced. @param {any[]} l @param {number} i @param {any} v */
    replace_at: (l, i, v) => {
      check(l);
      if (!Number.isInteger(i) || i < 0 || i >= l.length) throw new Constraint_Error(`${name}: no element ${shown(i)}`);
      return make([...l.slice(0, i), v, ...l.slice(i + 1)]);
    },
    /** @param {any} a @param {any} b */
    equal(a, b) {
      check(a);
      check(b);
      const eq = typeof (/** @type {any} */ (element)).equal === 'function'
        ? /** @type {any} */ (element).equal : Object.is;
      return a.length === b.length && a.every((/** @type {any} */ e, /** @type {number} */ i) => eq(e, b[i]));
    },
  };
  return brand(Object.freeze(type));
}

