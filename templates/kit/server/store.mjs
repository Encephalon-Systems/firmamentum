// The site's data: one JSON file per collection in the site's data folder,
// kept in memory and written whole after each change, through a temporary
// file and a rename, so a crash leaves the old file or the new one, never
// half of either.
//
// Enough for a small site (thousands of accounts, tens of thousands of
// posts). A bigger one replaces this module with a database: the features
// use only collection(), and a collection's get, all, put, put_all, remove,
// remove_all and next_id.

import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync, fsyncSync, openSync, closeSync } from 'node:fs';
import { join } from 'node:path';
import { from_json, to_json, list_type } from '../firmamentum/index.js';

/**
 * The store in FOLDER.
 * @param {string} folder
 */
export function open_store(folder) {
  mkdirSync(folder, { recursive: true, mode: 0o700 });
  /** @type {Map<string, any>} */
  const open = new Map();

  /**
   * The collection NAME, of values of TYPE (a record with a numeric Id
   * field or a string Key field), at most MAX of them.
   * @param {string} name @param {any} type @param {{ max: number, key?: string }} options
   */
  function collection(name, type, options) {
    if (open.has(name)) return open.get(name);
    if (!/^[a-z_]+$/.test(name)) throw new Error(`store: no collection called ${name}`);
    const key = options.key ?? 'Id';
    const List = list_type(`Stored_${name}`, type, { max: options.max });
    const file = join(folder, `${name}.json`);
    /** @type {Map<any, any>} */
    const items = new Map();
    let last_id = 0;
    if (existsSync(file)) {
      // A file that does not read is a reason to stop, not to start empty:
      // starting empty would write over it.
      const data = JSON.parse(readFileSync(file, 'utf8'));
      if (data === null || typeof data !== 'object' || !Array.isArray(data.items) || !Number.isSafeInteger(data.last_id)) {
        throw new Error(`store: ${file} is not a collection`);
      }
      for (const v of from_json(List, data.items)) items.set(v[key], v);
      last_id = data.last_id;
    }
    const save = () => {
      const temp = `${file}.new`;
      const text = `{"last_id":${last_id},"items":${to_json(List, List.make([...items.values()]))}}`;
      writeFileSync(temp, text, { mode: 0o600 });
      const fd = openSync(temp, 'r');
      try {
        fsyncSync(fd);
      } finally {
        closeSync(fd);
      }
      renameSync(temp, file);
    };
    /**
     * Keep each of VALUES, as put does, in one write: all of them, or (when
     * there is no room) none. @param {any[]} values
     */
    const put_all = (values) => {
      const added = new Set();
      for (const v of values) {
        type.check(v);
        if (!items.has(v[key])) added.add(v[key]);
      }
      if (added.size > 0 && items.size + added.size > options.max) return false;
      for (const v of values) {
        items.set(v[key], v);
        if (typeof v[key] === 'number' && v[key] > last_id) last_id = v[key];
      }
      if (values.length > 0) save();
      return true;
    };
    /** Remove the values with these KEYS, in one write. @param {any[]} keys */
    const remove_all = (keys) => {
      let changed = false;
      for (const k of keys) if (items.delete(k)) changed = true;
      if (changed) save();
    };
    const c = Object.freeze({
      /** @param {any} k */
      get: (k) => items.get(k),
      all: () => [...items.values()],
      get size() {
        return items.size;
      },
      /** A fresh number for a new value's Id. */
      next_id: () => last_id + 1,
      /** Keep V (checked against the type), replacing any with its key. @param {any} v */
      put: (v) => put_all([v]),
      put_all,
      /** Remove the value with key K. @param {any} k */
      remove: (k) => remove_all([k]),
      remove_all,
    });
    open.set(name, c);
    return c;
  }
  return Object.freeze({ collection });
}
