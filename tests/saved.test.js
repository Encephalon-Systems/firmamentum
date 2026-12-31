import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, record, list_type, array_type, range, enumeration, string_type, Natural,
  saved, Saved_Failure, time_of, Time, routes, Positive, form, number_field, to_json, from_json,
} from '../src/index.js';

const Theme = enumeration('Theme', ['Light', 'Dark']);
const Settings = record('Settings', {
  Theme,
  Size: range('Text_Size', 10, 30),
  Seen: list_type('Seen_Ids', Natural, { max: 5 }),
  Last: Time,
});
const value = Settings.make({ Theme: 'Dark', Size: 14, Seen: Object.freeze([1, 2]), Last: time_of(1000) });

/** A storage like localStorage, which can be made to fail. */
function storage() {
  /** @type {Map<string, string>} */
  const items = new Map();
  return {
    items,
    full: false,
    broken: false,
    /** @param {string} k */
    getItem(k) {
      if (this.broken) throw new Error('SecurityError');
      return items.has(k) ? items.get(k) : null;
    },
    /** @param {string} k @param {string} v */
    setItem(k, v) {
      if (this.broken) throw new Error('SecurityError');
      if (this.full) throw Object.assign(new Error('full'), { name: 'QuotaExceededError' });
      items.set(k, v);
    },
    /** @param {string} k */
    removeItem(k) {
      if (this.broken) throw new Error('SecurityError');
      items.delete(k);
    },
  };
}

/** @param {any} r @param {string} why */
const refused = (r, why) => {
  A.equal(r.ok, false);
  A.equal(r.why, why);
  A.ok(Saved_Failure.valid(r.why));
};

test('a value saved loads back as itself', () => {
  const s = storage();
  const kept = saved('board.settings', Settings, { storage: s, version: 3 });
  refused(kept.load(), 'Missing');
  A.deepEqual({ ...kept.save(value) }, { ok: true });
  const back = kept.load();
  A.equal(back.ok, true);
  A.ok(Settings.equal(back.value, value));
  A.ok(Object.isFrozen(back.value) && Object.isFrozen(back));
  A.equal(s.items.get('board.settings'), `{"saved_by":"firmamentum","version":3,"value":${to_json(Settings, value)}}`);
  A.deepEqual({ ...kept.forget() }, { ok: true });
  refused(kept.load(), 'Missing');
});

test('what is not this version, or not this shape, is never used', () => {
  const s = storage();
  const kept = saved('k', Settings, { storage: s, version: 2 });
  const put = (/** @type {string} */ t) => s.items.set('k', t);
  const good = JSON.parse(s.items.get('k') ?? JSON.stringify({ saved_by: 'firmamentum', version: 2, value: JSON.parse(to_json(Settings, value)) }));
  put(JSON.stringify({ ...good, version: 1 }));
  refused(kept.load(), 'Stale');
  put(JSON.stringify({ ...good, version: 0 }));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify({ ...good, version: '2' }));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify(good).slice(0, 40));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify({ ...good, value: { ...good.value, Size: 99 } }));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify({ ...good, value: { ...good.value, Extra: 1 } }));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify({ ...good, saved_by: 'someone' }));
  refused(kept.load(), 'Damaged');
  put(JSON.stringify({ ...good, more: 1 }));
  refused(kept.load(), 'Damaged');
  const { value: _v, ...no_value } = good;
  put(JSON.stringify({ ...no_value, other: 1 }));
  refused(kept.load(), 'Damaged');
  const { version: _n, ...no_version } = good;
  put(JSON.stringify({ ...no_version, other: 1 }));
  refused(kept.load(), 'Damaged');
  put('[1, 2, 3]');
  refused(kept.load(), 'Damaged');
  put('"text"');
  refused(kept.load(), 'Damaged');
  put(JSON.stringify(good));
  A.equal(kept.load().ok, true);
  s.getItem = () => 7;
  refused(kept.load(), 'Missing', 'anything but text is nothing saved');
});

test('no storage, or no room, is said, not thrown', () => {
  const s = storage();
  const kept = saved('k', Settings, { storage: s });
  s.full = true;
  refused(kept.save(value), 'Full');
  s.full = false;
  s.setItem = () => { throw Object.assign(new Error('full'), { name: 'NS_ERROR_DOM_QUOTA_REACHED' }); };
  refused(kept.save(value), 'Full');
  s.setItem = () => { throw 'odd'; };
  refused(kept.save(value), 'Unavailable');
  s.broken = true;
  refused(kept.load(), 'Unavailable');
  refused(kept.forget(), 'Unavailable');
  const none = saved('k', Settings, { storage: null });
  refused(none.load(), 'Unavailable');
  refused(none.save(value), 'Unavailable');
  refused(none.forget(), 'Unavailable');
  // Node has no localStorage of its own unless told where to keep it.
  const page = saved('k', Settings);
  const had = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('SecurityError'); } });
    refused(page.load(), 'Unavailable');
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
    refused(page.load(), 'Unavailable');
    const s2 = storage();
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: s2 });
    A.equal(page.save(value).ok, true);
    A.equal(page.load().ok, true);
  } finally {
    if (had) Object.defineProperty(globalThis, 'localStorage', had);
    else delete globalThis.localStorage;
  }
});

test('only a value of the type is saved', () => {
  const kept = saved('k', Settings, { storage: storage() });
  A.throws(() => kept.save({ ...value }), Constraint_Error);
  A.throws(() => kept.save(null), Constraint_Error);
});

test('every kind of type saves and loads', () => {
  const Site = routes('Saved_Site', { Home: '/', Post: { path: '/p/:Id', params: { Id: Positive } } });
  const Days = array_type('Days', range('Day_No', 1, 3), string_type('Day_Name'));
  const F = form('Saved_Form', { N: number_field(Natural, { label: 'N', optional: true }) });
  const All = record('All_Kinds', { At: Site.Route, Days, Draft: F.Draft, Value: F.Value, Name: string_type('Who') });
  const v = All.make({
    At: Site.route('Post', { Id: 4 }), Days: Days.make(['a', 'b', 'c']), Draft: F.empty(), Value: F.Value.make({ N: null }), Name: 'Ann',
  });
  const kept = saved('all', All, { storage: storage() });
  kept.save(v);
  const back = kept.load();
  A.ok(back.ok && All.equal(back.value, v));
  const n = saved('n', Natural, { storage: storage() });
  n.save(5);
  A.equal(n.load().value, 5);
  A.ok(F.Value.equal(from_json(F.Value, { N: 3 }), F.Value.make({ N: 3 })));
});

test('saved refuses options that are not right', () => {
  A.throws(() => saved('', Settings), /is not a key/);
  A.throws(() => saved('a b', Settings), /is not a key/);
  A.throws(() => saved('.hidden', Settings), /is not a key/);
  A.throws(() => saved('x'.repeat(101), Settings), /is not a key/);
  A.ok(saved('x'.repeat(100), Settings));
  A.throws(() => saved(3, Settings), /is not a key/);
  A.throws(() => saved('k', {}), /the type of what it keeps/);
  A.throws(() => saved('k', Settings, null), /must be a plain object/);
  A.throws(() => saved('k', Settings, { place: 'x' }), /no option place/);
  A.throws(() => saved('k', Settings, { version: 0 }), /version must be a whole number from 1/);
  A.throws(() => saved('k', Settings, { version: 1.5 }), /version/);
  A.ok(Program_Error);
});
