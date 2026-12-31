// @ts-check
// State kept between visits, in the browser's localStorage, behind a type.
//
//   const Settings_Saved = saved('notice-board.settings', Settings, { version: 2 });
//   const got = Settings_Saved.load();   // { ok: true, value } or { ok: false, why }
//   Settings_Saved.save(value);          // { ok: true } or { ok: false, why }
//
// What is read back goes through the same checks as a server's reply
// (from_json), so a value saved by an older page, edited by hand or cut
// short is refused, never used. Each save is written whole, in one step,
// after it has been read back and found equal to what was saved: a stored
// value is either the last one saved or the one before it.

import { Program_Error, shown } from './errors.js';
import { is_type } from './brand.js';
import { enumeration, Positive } from './scalars.js';
import { from_json, to_json } from './json.js';
import { freeze, own, own_keys, is_array, get_prototype, has_own, matches, same, OBJECT_PROTOTYPE, is_plain } from './primordials.js';

const JSON_PARSE = JSON.parse;

/** Why a load or save did not happen. */
export const Saved_Failure = enumeration('Saved_Failure', [
  'Missing',       //  nothing saved yet (or it was forgotten)
  'Stale',         //  saved by another version of the page
  'Damaged',       //  not what this page saves: cut short, edited, or the wrong shape
  'Unavailable',   //  no storage (a private window, storage turned off)
  'Full',          //  the storage has no room for it
]);


const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** @param {string} why */
const failed = (why) => freeze({ ok: false, why });

/**
 * A value of TYPE kept under KEY (letters, digits, . _ and -). Options:
 *   version  a whole number from 1, to be raised whenever TYPE changes so
 *            that what an older page saved reads as Stale (by default 1)
 *   storage  where to keep it (by default localStorage; a test gives its own)
 * Gives { load(), save(value), forget() }.
 * @param {string} key
 * @param {any} type
 * @param {{ version?: number, storage?: any }} [options]
 */
export function saved(key, type, options = {}) {
  if (typeof key !== 'string' || !matches(KEY, key)) throw new Program_Error(`saved: ${shown(key)} is not a key (letters, digits, . _ -, at most 100)`);
  if (!is_type(type)) throw new Program_Error('saved needs the type of what it keeps');
  if (!is_plain(options)) throw new Program_Error('saved: the options must be a plain object');
  const names = own_keys(options);
  for (let i = 0; i < names.length; i++) {
    if (names[i] !== 'version' && names[i] !== 'storage') throw new Program_Error(`saved: no option ${String(names[i])}`);
  }
  const version = own(options, 'version') ?? 1;
  if (!Positive.valid(version)) throw new Program_Error('saved: the version must be a whole number from 1');
  const given_storage = own(options, 'storage');

  /** The storage, or null when the page has none. */
  function storage() {
    if (given_storage !== undefined) return given_storage;
    try {
      return globalThis.localStorage ?? null;   //  reading it can itself throw (storage turned off)
    } catch (e) {
      return null;
    }
  }

  /** @param {string | null} text */
  function decode(text) {
    if (text === null) return failed('Missing');
    let data;
    try {
      data = JSON_PARSE(text);
    } catch (e) {
      return failed('Damaged');
    }
    if (!is_plain(data) || own_keys(data).length !== 3 || own(data, 'saved_by') !== 'firmamentum' || !has_own(data, 'version') || !has_own(data, 'value')) {
      return failed('Damaged');
    }
    if (data.version !== version) return failed(Positive.valid(data.version) ? 'Stale' : 'Damaged');
    try {
      return freeze({ ok: true, value: from_json(type, data.value) });
    } catch (e) {
      return failed('Damaged');
    }
  }

  return freeze({
    /** What was saved: { ok: true, value } or { ok: false, why } (a Saved_Failure). */
    load() {
      const s = storage();
      if (s === null) return failed('Unavailable');
      let text;
      try {
        text = s.getItem(key);
      } catch (e) {
        return failed('Unavailable');
      }
      return decode(typeof text === 'string' ? text : null);
    },
    /**
     * Keep VALUE (a value of the type; anything else is Constraint_Error).
     * @param {any} value
     */
    save(value) {
      const json = to_json(type, value);
      const text = `{"saved_by":"firmamentum","version":${version},"value":${json}}`;
      // Read back before it is written: what is kept is what will load.
      const back = decode(text);
      if (!back.ok || !(typeof type.equal === 'function' ? type.equal(/** @type {any} */ (back).value, value) : same(/** @type {any} */ (back).value, value))) {
        throw new Program_Error(`saved ${key}: the value does not read back as itself`);   //  never, for Firmamentum's own types
      }
      const s = storage();
      if (s === null) return failed('Unavailable');
      try {
        s.setItem(key, text);   //  one step: the old text or the new, never part of either
      } catch (e) {
        const n = /** @type {any} */ (e)?.name;
        return failed(n === 'QuotaExceededError' || n === 'NS_ERROR_DOM_QUOTA_REACHED' ? 'Full' : 'Unavailable');
      }
      return freeze({ ok: true });
    },
    /** Forget what was saved. */
    forget() {
      const s = storage();
      if (s === null) return failed('Unavailable');
      try {
        s.removeItem(key);
      } catch (e) {
        return failed('Unavailable');
      }
      return freeze({ ok: true });
    },
  });
}
