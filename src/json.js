// @ts-check
// Data from outside (a server's JSON) made into checked values.

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { is_type } from './brand.js';
import { Time, time_of_iso } from './time.js';

/** @param {any} v */
function is_plain(v) {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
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
  if (type === Time && typeof data === 'string') {
    try {
      return time_of_iso(data);
    } catch (e) {
      throw new Constraint_Error(`${where}: ${/** @type {Error} */ (e).message}`);
    }
  }
  switch (type.kind) {
    case 'record': {
      if (!is_plain(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not an object`);
      /** @type {Record<string, any>} */
      const out = {};
      for (const key of Object.keys(/** @type {object} */ (data))) {
        if (!type.fields.includes(key)) throw new Constraint_Error(`${where}: no field ${key}`);
        out[key] = from_json(type.field_type(key), /** @type {any} */ (data)[key], `${where}.${key}`);
      }
      return at(where, () => type.make(out));
    }
    case 'list': {
      if (!Array.isArray(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not a list`);
      if (data.length > type.max) throw new Constraint_Error(`${where}: ${data.length} elements, more than ${type.max}`);
      return at(where, () => type.make(data.map((e, i) => from_json(type.element, e, `${where}[${i}]`))));
    }
    case 'array': {
      if (!Array.isArray(data)) throw new Constraint_Error(`${where}: ${shown(data)} is not a list`);
      return at(where, () => type.make(data.map((e, i) => from_json(type.element, e, `${where}[${i}]`))));
    }
    default:
      return at(where, () => type.check(data));
  }
}
