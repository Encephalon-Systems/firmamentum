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
import { brand, is_type, set_copier, copier_of } from './brand.js';
import {
  freeze, is_frozen, map_get, set_own, push_own, copy_part, same, is_integer, get_prototype, own_keys, own_descriptor, has_own, object_create, is_array, is_safe_integer,
  OBJECT_PROTOTYPE, ARRAY_PROTOTYPE, matches, map_has, weak_map_get, weak_map_set, weak_map_has, weak_set_add, weak_set_has,
} from './primordials.js';

/** @typedef {import('./scalars.js').Type} Type */

/** @param {string} name */
function need_name(name) {
  if (typeof name !== 'string' || !matches(/^[A-Za-z][A-Za-z0-9_]*$/, name) || matches(/__|_$/, name)) {
    throw new Program_Error(`a type's name must be an Ada identifier, not ${shown(name)}`);
  }
}

/**
 * V, of TYPE, as a value that shares no array with it: V itself when it
 * holds none. @param {Type} type @param {any} v
 */
function own_copy(type, v) {
  const copy = copier_of(type);
  return copy === undefined ? v : copy(v);
}

/** @param {any} v */
function is_plain(v) {
  if (v === null || typeof v !== 'object' || is_array(v)) return false;
  const proto = get_prototype(v);
  return proto === OBJECT_PROTOTYPE || proto === null;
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
      // Its own copy of an array: changing the one given changes no default.
      spec.set(field, { type: d.type, has_default: true, default: own_copy(d.type, d.default) });
    } else {
      throw new Program_Error(`${name}.${field}: not a type`);
    }
  }
  const field_names = Object.freeze([...spec.keys()]);
  // The fields with their types, walked by index when a value is checked
  // or made: never through an iterator a later script could replace.
  const field_specs = Object.freeze([...spec].map(([field, s]) => Object.freeze({ field, s })));

  /**
   * Why V is not a value of this type, or null.
   * @param {any} v
   * @param {boolean} [frozen]  whether it must be frozen (a value made here)
   * @returns {string | null}
   */
  function why(v, frozen = true) {
    if (!is_plain(v)) return `${shown(v)} is not a record`;
    if (frozen && !is_frozen(v)) return 'not a value made by the type (it is not frozen)';
    const keys = own_keys(v);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || !map_has(spec, key)) return `no field ${String(key)}`;
      const d = own_descriptor(v, key);
      if (!d || !has_own(d, 'value')) return `${key} is a getter, not a field`;
    }
    for (let i = 0; i < field_specs.length; i++) {
      const { field, s } = field_specs[i];
      if (!has_own(v, field)) return `${field} is missing`;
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
    const out = object_create(OBJECT_PROTOTYPE);
    const keys = own_keys(given);
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (typeof key !== 'string' || !map_has(spec, key)) throw new Constraint_Error(`${name}: no field ${String(key)}`);
    }
    for (let i = 0; i < field_specs.length; i++) {
      const { field, s } = field_specs[i];
      if (has_own(given, field)) set_own(out, field, given[field]);
      else if (s.has_default) set_own(out, field, own_copy(s.type, s.default));   //  else missing: why says so
    }
    freeze(out);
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
      const s = map_get(spec, f);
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
      return make({ ...r, ...changes });   //  make refuses a field the type does not have
    },
    /** @param {any} a @param {any} b */
    equal(a, b) {
      type.check(a);
      type.check(b);
      for (let i = 0; i < field_specs.length; i++) {
        const f = field_specs[i].field;
        const t = field_specs[i].s.type;
        if (!(typeof t.equal === 'function' ? t.equal(a[f], b[f]) : same(a[f], b[f]))) return false;
      }
      return true;
    },
  };
  if (field_specs.some(({ s }) => copier_of(s.type) !== undefined)) {
    set_copier(type, (v) => {
      const out = object_create(OBJECT_PROTOTYPE);
      for (let i = 0; i < field_specs.length; i++) {
        const { field, s } = field_specs[i];
        set_own(out, field, own_copy(s.type, v[field]));
      }
      return freeze(out);
    });
  }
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
  if (!(length <= 2 ** 24)) {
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
    const got = weak_map_get(store, a);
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
      if (weak_set_has(constants, this)) throw new Constraint_Error(`${name}: a constant cannot change`);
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
    const a = object_create(proto);
    freeze(a);
    weak_map_set(store, a, list);
    if (constant) weak_set_add(constants, a);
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
      if (!is_array(list)) throw new Constraint_Error(`${name}: ${shown(list)} is not a list`);
      if (list.length !== length) throw new Constraint_Error(`${name}: ${list.length} elements given, ${length} needed`);
      const copy = new Array(length);
      for (let s = 0; s < length; s++) {
        if (!has_own(list, s)) throw new Constraint_Error(`${name}: element ${s} is missing (a hole)`);
        try {
          copy[s] = element.check(list[s]);
        } catch (e) {
          throw new Constraint_Error(`${name} (${index_at(s)}): ${/** @type {Error} */ (e).message}`);
        }
      }
      return build(copy, opts.constant === true);
    },
    // (others => V): each element its own, so that changing one array in it
    // changes no other.
    /** @param {any} v @param {{ constant?: boolean }} [opts] */
    filled(v, opts = {}) {
      element.check(v);
      const copy = copier_of(element);
      const list = new Array(length).fill(v);
      if (copy !== undefined) for (let s = 0; s < length; s++) list[s] = copy(v);
      return build(list, opts.constant === true);
    },
    /** @param {any} v */
    check(v) {
      items(v);
      return v;
    },
    /** @param {any} v */
    valid: (v) => v !== null && typeof v === 'object' && weak_map_has(store, v),
    /** @param {any} v */
    image: (v) => `(${[...items(v)].map((e) => element.image(e)).join(', ')})`,
    /** @param {any} a @param {any} b */
    equal(a, b) {
      const x = items(a);
      const y = items(b);
      return x.every((e, s) =>
        typeof (/** @type {any} */ (element)).equal === 'function' ? /** @type {any} */ (element).equal(e, y[s]) : same(e, y[s]));
    },
    /** @param {any} a */
    is_constant: (a) => (items(a), weak_set_has(constants, a)),
  };
  set_copier(type, (a) => {
    const list = items(a);
    /** @type {any[]} */
    const out = [];
    for (let s = 0; s < length; s++) push_own(out, own_copy(element, list[s]));
    return build(out, weak_set_has(constants, a));
  });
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
  if (!is_safe_integer(max) || max < 0) throw new Program_Error(`${name}: max must be a natural number`);

  /** @param {any} v @returns {string | null} */
  function why(v) {
    if (!is_array(v) || get_prototype(v) !== ARRAY_PROTOTYPE) return `${shown(v)} is not a list`;
    if (!is_frozen(v)) return 'the list is not frozen';
    if (v.length > max) return `${v.length} elements, more than ${max}`;
    const keys = own_keys(v);
    if (keys.length !== v.length + 1) return 'the list has holes or extra properties';
    for (let i = 0; i < v.length; i++) {
      // Every index is there (the count of keys says so): a getter is not an element.
      const d = /** @type {PropertyDescriptor} */ (own_descriptor(v, i));
      if (!has_own(d, 'value')) return `element ${i} is a getter`;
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
    if (!is_array(given)) throw new Constraint_Error(`${name}: ${shown(given)} is not a list`);
    const copy = [];
    for (let i = 0; i < given.length; i++) {
      if (!has_own(given, i)) throw new Constraint_Error(`${name}: element ${i} is missing (a hole)`);
      push_own(copy, given[i]);
    }
    return check(freeze(copy));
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
    append: (l, ...items) => {
      const out = copy_part(check(l), 0, l.length);
      for (let i = 0; i < items.length; i++) push_own(out, items[i]);
      return make(out);
    },
    /** A new list without the element at I. @param {any[]} l @param {number} i */
    remove_at: (l, i) => {
      check(l);
      if (!is_integer(i) || i < 0 || i >= l.length) throw new Constraint_Error(`${name}: no element ${shown(i)}`);
      const out = copy_part(l, 0, i);
      for (let j = i + 1; j < l.length; j++) push_own(out, l[j]);
      return make(out);
    },
    /** A new list, the element at I replaced. @param {any[]} l @param {number} i @param {any} v */
    replace_at: (l, i, v) => {
      check(l);
      if (!is_integer(i) || i < 0 || i >= l.length) throw new Constraint_Error(`${name}: no element ${shown(i)}`);
      const out = copy_part(l, 0, l.length);
      set_own(out, i, v);
      return make(out);
    },
    /** @param {any} a @param {any} b */
    equal(a, b) {
      check(a);
      check(b);
      const eq = typeof (/** @type {any} */ (element)).equal === 'function'
        ? /** @type {any} */ (element).equal : same;
      if (a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (!eq(a[i], b[i])) return false;
      return true;
    },
  };
  if (copier_of(element) !== undefined) {
    set_copier(type, (l) => {
      /** @type {any[]} */
      const out = [];
      for (let i = 0; i < l.length; i++) push_own(out, own_copy(element, l[i]));
      return freeze(out);
    });
  }
  return brand(Object.freeze(type));
}

