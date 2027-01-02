// @ts-check
// Data from outside (a server's JSON) made into checked values.

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { is_type, is_or_narrows } from './brand.js';
import { Time, time_of_iso } from './time.js';
import { is_array, get_prototype, own_keys, object_create, set_own, push_own, json_stringify, OBJECT_PROTOTYPE } from './primordials.js';

/** Whether record type T has a field Name. @param {any} t @param {string} name */
function has_field(t, name) {
  for (let i = 0; t.fields[i] !== undefined; i++) if (t.fields[i] === name) return true;
  return false;
}

/** Each element of LIST through F, without the list's own map. @param {any[]} list @param {(e: any, i: number) => any} f */
function each(list, f) {
  /** @type {any[]} */
  const out = [];
  for (let i = 0; i < list.length; i++) push_own(out, f(list[i], i));
  return out;
}

/** @param {any} v */
function is_plain(v) {
  if (v === null || typeof v !== 'object' || is_array(v)) return false;
  const proto = get_prototype(v);
  return proto === OBJECT_PROTOTYPE || proto === null;
}

// --------------------------------------------------------------- from JSON

/**
 * A value of Type from data read as JSON (JSON.parse's result, a server's
 * reply): records and lists are made all the way down, each part checked
 * by its type; a Time may be ISO 8601 text ("2026-12-31T12:00:00Z").
 * A field the type does not have, one missing, or a value of
 * the wrong kind is Constraint_Error, naming where it is. Arrays (the
 * array_type kind) are made from a list of their elements.
 * @param {any} type
 * @param {unknown} data
 * @param {string} [where]   for messages
 */
export function from_json(type, data, where = type?.name ?? 'value') {
  if (!is_type(type)) throw new Program_Error('from_json takes a type Firmamentum made');
  const at = (/** @type {string} */ p, /** @type {() => any} */ f) => {
    try {
      return f();
    } catch (e) {
      if (e instanceof Constraint_Error && !e.message.startsWith(p)) throw new Constraint_Error(`${p}: ${e.message}`);
      throw e;
    }
  };
  if (typeof data === 'string' && is_or_narrows(type, Time)) {
    return at(where, () => type.check(time_of_iso(data)));
  }
  switch (type.kind) {
    case 'record': {
      if (!is_plain(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not an object`);
      /** @type {Record<string, any>} */
      const out = object_create(null);
      const keys = own_keys(/** @type {object} */ (data));
      for (let i = 0; i < keys.length; i++) {
        const key = keys[i];
        if (typeof key !== 'string' || !has_field(type, key)) throw new Constraint_Error(`${where}: no field ${String(key)}`);
        out[key] = from_json(type.field_type(key), /** @type {any} */ (data)[key], `${where}.${key}`);
      }
      return at(where, () => type.make(out));
    }
    case 'list': {
      if (!is_array(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not a list`);
      // Refused before its elements are read: a reply of a million notices
      // costs nothing to turn away.
      if (data.length > type.max) throw new Constraint_Error(`${where}: ${data.length} elements, more than ${type.max}`);
      return at(where, () => type.make(each(data, (e, i) => from_json(type.element, e, `${where}[${i}]`))));
    }
    case 'array': {
      if (!is_array(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not a list`);
      if (data.length !== type.length) throw new Constraint_Error(`${where}: ${data.length} elements given, ${type.length} needed`);
      return at(where, () => type.make(each(data, (e, i) => from_json(type.element, e, `${where}[${i}]`))));
    }
    case 'optional':
      return data === null ? null : from_json(type.base, data, where);
    case 'route': {
      if (!is_plain(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not an object`);
      const keys = own_keys(/** @type {object} */ (data));
      for (let i = 0; i < keys.length; i++) {
        if (keys[i] !== 'Name' && keys[i] !== 'Params') throw new Constraint_Error(`${where}: no field ${String(keys[i])}`);
      }
      const d = /** @type {any} */ (data);
      const params_type = at(`${where}.Name`, () => type.params_of(d.Name));
      return type.make(d.Name, from_json(params_type, d.Params, `${where}.Params`));
    }
    default:
      // JSON can say -0, and some servers do: it is 0 here.
      return at(where, () => type.check(data === 0 ? 0 : data));
  }
}

// ----------------------------------------------------------------- to JSON

/**
 * VALUE, of TYPE, as JSON text that from_json(TYPE, JSON.parse(text))
 * makes back into an equal value: records as objects, lists and arrays as
 * lists of their elements. A value that is not of the type is
 * Constraint_Error.
 * @param {any} type
 * @param {unknown} value
 */
export function to_json(type, value) {
  if (!is_type(type)) throw new Program_Error('to_json takes a type Firmamentum made');
  return json_stringify(plain_of(type, type.check(value)));
}

/**
 * LIST with a toJSON of its own, undefined: JSON.stringify looks for one on
 * every object it writes, and would run one planted on Array.prototype or
 * Object.prototype. (A record's object has no prototype to plant it on, and
 * a string, number or boolean is never asked.) @param {any[]} list
 */
function as_it_is(list) {
  set_own(list, 'toJSON', undefined);
  return list;
}

/** @param {any} type @param {any} v @returns {any} */
function plain_of(type, v) {
  switch (type.kind) {
    case 'record': {
      const out = object_create(null);
      for (let i = 0; t_field(type, i) !== undefined; i++) {
        const f = t_field(type, i);
        out[f] = plain_of(type.field_type(f), v[f]);
      }
      return out;
    }
    case 'list':
      return as_it_is(each(v, (e) => plain_of(type.element, e)));
    case 'array':
      return as_it_is(each(v.to_list(), (e) => plain_of(type.element, e)));
    case 'optional':
      return v === null ? null : plain_of(type.base, v);
    case 'route': {
      const out = object_create(null);
      out.Name = v.Name;
      out.Params = plain_of(type.params_of(v.Name), v.Params);
      return out;
    }
    default:
      return v;
  }
}

/** @param {any} t @param {number} i */
function t_field(t, i) {
  return t.fields[i];
}
