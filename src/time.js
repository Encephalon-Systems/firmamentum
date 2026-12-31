// @ts-check
// Time, as Ada.Calendar has it: a point in time and a duration are
// different types, and arithmetic says which it makes. A Time is a frozen
// record (whole milliseconds since 1970-01-01 UTC, from year 1 to year
// 9999), so that it cannot be mistaken for a number; a Duration is a
// whole number of milliseconds, of either sign.
//
//   Time + Duration -> Time        add (t, d)
//   Time - Duration -> Time        subtract (t, d)
//   Time - Time     -> Duration    difference (a, b)
//   Time + Time                    no such operation
//
// And the formatting a page needs: a clock time or date in any language
// the browser knows, and "5 minutes ago", refusing invalid dates and
// languages rather than showing "Invalid Date".

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { range, Positive } from './scalars.js';
import { record } from './records.js';

/** Year 1, January 1st, 00:00 UTC, and the last millisecond of 9999. */
const FIRST_MS = -62135596800000;
const LAST_MS = 253402300799999;

export const Milliseconds = range('Milliseconds', FIRST_MS, LAST_MS);
export const Duration = range('Duration', FIRST_MS - LAST_MS, LAST_MS - FIRST_MS);
export const Time = record('Time', { Milliseconds });

/** The Time Ms milliseconds after 1970-01-01 UTC. @param {number} ms */
export function time_of(ms) {
  return Time.make({ Milliseconds: ms });
}

/**
 * Now, to the millisecond. Now_Source is for tests (and a page that keeps
 * its own clock); by default the system's.
 * @param {() => number} [now_source]
 */
export function clock(now_source = Date.now) {
  return time_of(Math.floor(now_source()));
}

/** The Time a JavaScript Date names. @param {Date} d */
export function time_of_date(d) {
  if (!(d instanceof Date)) throw new Constraint_Error(`${shown(d)} is not a Date`);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) throw new Constraint_Error('an invalid Date');
  return time_of(ms);
}

/**
 * The Time an ISO 8601 text names, with its zone or Z: "2026-12-31T12:00:00Z".
 * A date alone ("2026-12-31") is midnight UTC. Anything else is refused,
 * not guessed at, as Date.parse would.
 * @param {string} s
 */
export function time_of_iso(s) {
  if (typeof s !== 'string') throw new Constraint_Error(`${shown(s)} is not a string`);
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2}))?$/.exec(s);
  if (!m) throw new Constraint_Error(`${shown(s)} is not an ISO 8601 date and time with its zone`);
  const [, y, mo, d, hh = '00', mm = '00', ss = '00', frac = '0', zone = 'Z'] = m;
  const year = Number(y);
  const month = Number(mo);
  const day = Number(d);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > days_in_month(year, month)
    || Number(hh) > 23 || Number(mm) > 59 || Number(ss) > 59) {
    throw new Constraint_Error(`${shown(s)} names no such moment`);
  }
  const base = Date.UTC(2000, month - 1, day, Number(hh), Number(mm), Number(ss), Number(frac.padEnd(3, '0')));
  // Date.UTC reads years below 100 as 19xx: set the year itself.
  const at = new Date(base);
  at.setUTCFullYear(year);
  let ms = at.getTime();
  if (zone !== 'Z') {
    const sign = zone[0] === '+' ? 1 : -1;
    const zh = Number(zone.slice(1, 3));
    const zm = Number(zone.slice(4, 6));
    if (zh > 23 || zm > 59) throw new Constraint_Error(`${shown(s)}: no such zone`);
    ms -= sign * (zh * 60 + zm) * 60000;
  }
  return time_of(ms);
}

/** @param {number} year @param {number} month */
function days_in_month(year, month) {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
}

/** T as ISO 8601 in UTC: "2026-12-31T12:00:00.000Z". @param {any} t */
export function iso(t) {
  return new Date(Time.check(t).Milliseconds).toISOString();   //  four-digit years, 0001 to 9999
}

// ------------------------------------------------------------ arithmetic

/** @param {any} t @param {number} d */
export function add(t, d) {
  Time.check(t);
  Duration.check(d);
  return time_of(t.Milliseconds + d);   // time_of refuses a time past the range
}

/** @param {any} t @param {number} d */
export function subtract(t, d) {
  Time.check(t);
  Duration.check(d);
  return time_of(t.Milliseconds - d);
}

/** A - B: how long after B A is (negative if before). @param {any} a @param {any} b */
export function difference(a, b) {
  Time.check(a);
  Time.check(b);
  return Duration.check(a.Milliseconds - b.Milliseconds);
}

/** @param {any} a @param {any} b */
export function earlier(a, b) {
  return Time.check(a).Milliseconds < Time.check(b).Milliseconds;
}

/** @param {number} n */
export const seconds = (n) => Duration.mul(n, 1000);
/** @param {number} n */
export const minutes = (n) => Duration.mul(n, 60_000);
/** @param {number} n */
export const hours = (n) => Duration.mul(n, 3_600_000);
/** @param {number} n */
export const days = (n) => Duration.mul(n, 86_400_000);

// ------------------------------------------------------------ formatting

/**
 * The language tag, as the browser knows it; refused if it is not one.
 * @param {unknown} locale
 * @returns {string | undefined}
 */
function language(locale) {
  if (locale === undefined) return undefined;
  if (typeof locale !== 'string') throw new Constraint_Error(`a language must be a tag like "en-GB", not ${shown(locale)}`);
  try {
    return Intl.getCanonicalLocales(locale)[0];
  } catch {
    throw new Constraint_Error(`${shown(locale)} is not a language tag`);
  }
}

const STYLES = new Set(['full', 'long', 'medium', 'short']);

/**
 * T as the reader's clock and calendar show it. Options:
 *   date, time   'full' | 'long' | 'medium' | 'short' (at least one; by
 *                default time 'medium' alone)
 *   locale       a language tag, by default the browser's
 *   zone         an IANA time zone ("Europe/London", "UTC"), by default
 *                the browser's
 * @param {any} t
 * @param {{ date?: string, time?: string, locale?: string, zone?: string }} [options]
 */
export function format_time(t, options = {}) {
  Time.check(t);
  for (const k of Object.keys(options)) {
    if (!['date', 'time', 'locale', 'zone'].includes(k)) throw new Program_Error(`format_time: no option ${k}`);
  }
  const { date, time = date ? undefined : 'medium', locale, zone } = options;
  for (const [k, v] of [['date', date], ['time', time]]) {
    if (v !== undefined && !STYLES.has(/** @type {string} */ (v))) throw new Constraint_Error(`format_time: ${k} ${shown(v)} is not full, long, medium or short`);
  }
  /** @type {Intl.DateTimeFormatOptions} */
  const o = {};
  if (date) o.dateStyle = /** @type {any} */ (date);
  if (time) o.timeStyle = /** @type {any} */ (time);
  if (zone !== undefined) {
    if (typeof zone !== 'string') throw new Constraint_Error(`a time zone must be a name, not ${shown(zone)}`);
    o.timeZone = zone;
  }
  let f;
  try {
    f = new Intl.DateTimeFormat(language(locale), o);
  } catch (e) {
    if (e instanceof Constraint_Error) throw e;
    throw new Constraint_Error(`format_time: ${shown(zone)} is not a time zone`);
  }
  return f.format(new Date(t.Milliseconds));
}

/** The largest unit that fits, and how many: seconds up to years. */
const UNITS = /** @type {const} */ ([
  ['year', 365.2425 * 86_400_000], ['month', 30.436875 * 86_400_000], ['week', 7 * 86_400_000],
  ['day', 86_400_000], ['hour', 3_600_000], ['minute', 60_000], ['second', 1000],
]);

/**
 * How long ago (or how soon) T is, seen from Now: "5 minutes ago",
 * "in 2 days", "yesterday". Under ten seconds is "now".
 * @param {any} t
 * @param {any} now
 * @param {{ locale?: string }} [options]
 */
export function format_ago(t, now, options = {}) {
  for (const k of Object.keys(options)) {
    if (k !== 'locale') throw new Program_Error(`format_ago: no option ${k}`);
  }
  const d = difference(t, now);
  const f = new Intl.RelativeTimeFormat(language(options.locale), { numeric: 'auto' });
  if (Math.abs(d) < 10_000) return f.format(0, 'second');
  for (const [unit, size] of UNITS) {
    if (Math.abs(d) >= size) return f.format(Math.trunc(d / size), unit);
  }
  return f.format(Math.trunc(d / 1000), 'second');
}

/** For timers: an interval, in milliseconds, at least 16 (one frame). */
export const Interval = Positive.subtype('Interval', 16, 2 ** 31 - 1);
