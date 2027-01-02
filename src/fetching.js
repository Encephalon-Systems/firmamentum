// @ts-check
// Data from a server, fetched only from addresses the page allows, within a
// time and a size, and handed on only as a checked value.
//
//   const api = fetcher({ allow: ['https://api.example.org/notices/'] });
//   api.get('https://api.example.org/notices/today', Notices)
//     .then((r) => r.ok ? app.send('Loaded', r.value) : app.send('Failed', r.error));
//
// A request never rejects and never gives half an answer: its promise
// always resolves, to { ok: true, value } (the reply's JSON, made into a
// value of the type by from_json) or to { ok: false, error }, a Fetch_Error
// saying what went wrong. A reply larger than the limit is stopped as it
// arrives, not read and then refused.

import { Program_Error, shown } from './errors.js';
import { is_type } from './brand.js';
import { record } from './records.js';
import { enumeration, range, string_type, Positive } from './scalars.js';
import { from_json, to_json } from './json.js';
import {
  freeze, own, own_keys, is_array, get_prototype, set_has, string_slice, cut_short, push_own, ascii_lower, object_create, OBJECT_PROTOTYPE,
  is_plain, getter, matches,
} from './primordials.js';

// Taken when Firmamentum loads, as the primordials are.
const URL_ = globalThis.URL;
const URL_PROTO = URL_.prototype;
const url_href = getter(URL_PROTO, 'href');
const url_origin = getter(URL_PROTO, 'origin');
const url_protocol = getter(URL_PROTO, 'protocol');
const url_username = getter(URL_PROTO, 'username');
const url_password = getter(URL_PROTO, 'password');
const url_pathname = getter(URL_PROTO, 'pathname');
const url_search = getter(URL_PROTO, 'search');
const url_hash = getter(URL_PROTO, 'hash');
const JSON_PARSE = JSON.parse;
const TEXT_DECODER = globalThis.TextDecoder;
const ABORT_CONTROLLER = globalThis.AbortController;

/** What went wrong with a request. */
export const Fetch_Failure = enumeration('Fetch_Failure', [
  'Refused',       //  the address is not one the page allows
  'Timed_Out',     //  no whole reply within the time
  'Too_Large',     //  the reply is longer than the limit
  'Network',       //  no reply at all (offline, refused, a redirect)
  'Status',        //  a reply, but not a success (Status says which)
  'Not_Json',      //  the reply is not JSON in UTF-8
  'Wrong_Shape',   //  JSON, but not a value of the type
]);

export const Fetch_Error = record('Fetch_Error', {
  Kind: Fetch_Failure,
  Status: range('HTTP_Status', 0, 999),   //  0 when there was no reply
  Detail: string_type('Fetch_Detail', { max: 500 }),
});

const METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const OPTIONS = new Set(['allow', 'timeout_ms', 'max_bytes', 'fetch', 'timers', 'credentials', 'base']);
const TIMEOUT_MOST = 2 ** 31 - 1;
const CREDENTIALS = new Set(['omit', 'same-origin', 'include']);


/** @param {string} kind @param {number} status @param {string} detail */
function failure(kind, status, detail) {
  // Well-formed whatever the reply held: a Detail its type refused would
  // make the promise reject.
  const cut = detail.length > 500 ? `${cut_short(detail, 497)}...` : cut_short(detail, 500);
  return freeze({ ok: false, error: Fetch_Error.make({ Kind: kind, Status: status, Detail: cut }) });
}

/**
 * A fetcher. Options:
 *   allow        the addresses it may fetch: each a whole http or https
 *                address (an origin, or one ending in /, under which every
 *                address is allowed). Needed; nothing else is fetched.
 *   timeout_ms   how long a whole reply may take (by default 10,000; at most
 *                2,147,483,647, about 24 days: a browser's timer given
 *                more goes off at once)
 *   max_bytes    how long a reply may be (by default 1,000,000)
 *   credentials  'omit' (the default), 'same-origin' or 'include'
 *   base         what a relative address is read against (by default the
 *                page's own address)
 *   fetch, timers  stand-ins for the browser's, for tests
 * @param {Record<string, any>} options
 */
export function fetcher(options) {
  if (!is_plain(options)) throw new Program_Error('fetcher: the options must be a plain object');
  const names = own_keys(options);
  for (let i = 0; i < names.length; i++) {
    if (!set_has(OPTIONS, names[i])) throw new Program_Error(`fetcher: no option ${String(names[i])}`);
  }
  const allow = own(options, 'allow');
  if (!is_array(allow) || allow.length === 0) throw new Program_Error('fetcher: allow must list the addresses it may fetch');
  /** @type {string[]} */
  const prefixes = [];
  for (let i = 0; i < allow.length; i++) {
    const a = allow[i];
    let u;
    try {
      u = new URL_(a);
    } catch (e) {
      throw new Program_Error(`fetcher: ${shown(a)} is not a whole address`);
    }
    if ((url_protocol(u) !== 'https:' && url_protocol(u) !== 'http:') || url_username(u) !== '' || url_password(u) !== '' || url_search(u) !== '' || url_hash(u) !== '') {
      throw new Program_Error(`fetcher: ${shown(a)} must be an http or https address, without a query, fragment or user`);
    }
    // An origin, or an address ending in /, allows everything under it;
    // any other address, itself alone.
    push_own(prefixes, url_pathname(u) === '/' ? `${url_origin(u)}/` : url_href(u));
  }
  const timeout_ms = own(options, 'timeout_ms') ?? 10_000;
  const max_bytes = own(options, 'max_bytes') ?? 1_000_000;
  if (!Positive.valid(timeout_ms) || timeout_ms > TIMEOUT_MOST) throw new Program_Error(`fetcher: timeout_ms must be a whole number of milliseconds, at most ${TIMEOUT_MOST}`);
  if (!Positive.valid(max_bytes)) throw new Program_Error('fetcher: max_bytes must be a whole number of bytes');
  const credentials = own(options, 'credentials') ?? 'omit';
  if (!set_has(CREDENTIALS, credentials)) throw new Program_Error(`fetcher: no credentials ${shown(credentials)}`);
  const base = own(options, 'base') ?? globalThis.location?.href;
  const do_fetch = own(options, 'fetch') ?? globalThis.fetch;
  if (typeof do_fetch !== 'function') throw new Program_Error('fetcher: there is no fetch to use');
  const given_timers = own(options, 'timers');
  const timers = given_timers === undefined
    ? { set_timeout: (/** @type {Function} */ f, /** @type {number} */ ms) => globalThis.setTimeout(f, ms), clear_timeout: (/** @type {any} */ id) => globalThis.clearTimeout(id) }
    : { set_timeout: own(given_timers, 'set_timeout'), clear_timeout: own(given_timers, 'clear_timeout') };
  if (typeof timers.set_timeout !== 'function' || typeof timers.clear_timeout !== 'function') {
    throw new Program_Error('fetcher: timers needs set_timeout and clear_timeout');
  }

  /** The whole address URL names, when the page allows it; else null. @param {any} url */
  function allowed(url) {
    if (typeof url !== 'string') return null;
    let u;
    try {
      u = base === undefined ? new URL_(url) : new URL_(url, base);
    } catch (e) {
      return null;
    }
    if (url_username(u) !== '' || url_password(u) !== '') return null;
    // An escaped dot, slash or backslash in the path: many servers decode
    // it and then climb out of the folder allowed (/v1/..%2Fadmin).
    if (hides_a_step(url_pathname(u))) return null;
    const href = url_href(u);
    for (let i = 0; i < prefixes.length; i++) {
      const p = prefixes[i];
      if (href === p || (p[p.length - 1] === '/' && string_slice(href, 0, p.length) === p)) return href;
    }
    return null;
  }

  /**
   * @param {string} method
   * @param {any} url
   * @param {any} type
   * @param {string | undefined} body
   */
  async function request(method, url, type, body) {
    const href = allowed(url);
    if (href === null) return failure('Refused', 0, `${shown(url)} is not an address this page may fetch`);
    const controller = new ABORT_CONTROLLER();
    let timed_out = false;
    const timer = timers.set_timeout(() => {
      timed_out = true;
      controller.abort();
    }, timeout_ms);
    try {
      /** @type {any} */
      let response;
      try {
        // With no prototype: a script that put mode, referrer or body on
        // Object.prototype cannot slip them into the request.
        /** @type {Record<string, any>} */
        const init = object_create(null);
        const headers = object_create(null);
        headers.Accept = 'application/json';
        if (body !== undefined) {
          headers['Content-Type'] = 'application/json';
          init.body = body;
        }
        init.method = method;
        init.signal = controller.signal;
        init.credentials = credentials;
        init.redirect = 'error';   //  a redirect could lead outside what is allowed
        init.mode = 'cors';
        init.referrerPolicy = 'no-referrer';
        init.cache = 'no-store';
        init.headers = headers;
        response = await do_fetch(href, init);
      } catch (e) {
        if (timed_out) return failure('Timed_Out', 0, `no reply within ${timeout_ms} ms`);
        return failure('Network', 0, `no reply: ${/** @type {Error} */ (e)?.message ?? shown(e)}`);
      }
      const status = typeof response?.status === 'number' ? response.status : 0;
      if (!(status >= 200 && status <= 299)) {
        unread(response);
        return failure('Status', status >= 0 && status <= 999 ? status : 0, `the server answered ${status}`);
      }
      const kind = response.headers?.get?.('content-type') ?? '';
      if (type === null) {
        // The content does not matter: it is not read, whatever it is.
        unread(response);
        return freeze({ ok: true, value: null });
      }
      if (!is_json(kind)) {
        unread(response);
        return failure('Not_Json', status, `the reply is ${shown(kind)}, not JSON`);
      }
      const declared = Number(response.headers?.get?.('content-length') ?? NaN);
      if (declared > max_bytes) {
        unread(response);
        return failure('Too_Large', status, `the reply is ${declared} bytes, more than ${max_bytes}`);
      }
      const bytes = await read_body(response, max_bytes, () => timed_out);
      if (bytes === TOO_LARGE) return failure('Too_Large', status, `the reply is more than ${max_bytes} bytes`);
      if (bytes === TIMED_OUT) return failure('Timed_Out', status, `no whole reply within ${timeout_ms} ms`);
      if (bytes === BROKEN) return failure('Network', status, 'the reply broke off');
      let text;
      try {
        text = new TEXT_DECODER('utf-8', { fatal: true }).decode(/** @type {Uint8Array} */ (bytes));
      } catch (e) {
        return failure('Not_Json', status, 'the reply is not UTF-8');
      }
      let data;
      try {
        data = JSON_PARSE(text);
      } catch (e) {
        return failure('Not_Json', status, `the reply is not JSON: ${/** @type {Error} */ (e).message}`);
      }
      try {
        return freeze({ ok: true, value: from_json(type, data) });
      } catch (e) {
        return failure('Wrong_Shape', status, /** @type {Error} */ (e).message);
      }
    } finally {
      timers.clear_timeout(timer);
    }
  }

  /** @param {any} type */
  function need_type(type) {
    if (!is_type(type)) throw new Program_Error('a request needs the type of its reply');
  }

  return freeze({
    /**
     * GET URL; its reply a value of TYPE.
     * @param {string} url @param {any} type
     */
    get(url, type) {
      need_type(type);
      return request('GET', url, type, undefined);
    },
    /**
     * Send VALUE, of BODY_TYPE, as JSON by METHOD (POST, PUT, PATCH or
     * DELETE) to URL; its reply a value of REPLY_TYPE, or null for a reply
     * whose content does not matter (204 No Content, say).
     * @param {string} method @param {string} url @param {any} body_type @param {any} value @param {any} reply_type
     */
    send(method, url, body_type, value, reply_type) {
      if (!set_has(METHODS, method)) throw new Program_Error(`send: no method ${shown(method)} (POST, PUT, PATCH or DELETE)`);
      if (!is_type(body_type)) throw new Program_Error('send needs the type of what it sends');
      if (reply_type !== null) need_type(reply_type);
      body_type.check(value);
      return request(method, url, reply_type, to_json(body_type, value));
    },
    /** Whether URL is an address this fetcher may fetch. @param {string} url */
    allows: (url) => allowed(url) !== null,
  });
}

/** Let go of a reply whose content is not wanted, so that no more of it comes. @param {any} response */
function unread(response) {
  response.body?.cancel?.()?.catch?.(() => {});
}

/** Whether a path has %2e, %2f or %5c (any case) in it. @param {string} p */
function hides_a_step(p) {
  for (let i = 0; p[i] !== undefined; i++) {
    if (p[i] === '%' && p[i + 1] !== undefined && p[i + 2] !== undefined) {
      const code = ascii_lower(p[i + 1] + p[i + 2]);
      if (code === '2e' || code === '2f' || code === '5c') return true;
    }
  }
  return false;
}

// A media type as RFC 6838 spells one: type/subtype, each of its own characters.
const JSON_KIND = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/(?:json|[a-z0-9][a-z0-9!#$&^_.+-]*\+json)$/;

/** Whether a Content-Type names JSON (application/json, or a +json type). @param {any} kind */
function is_json(kind) {
  if (typeof kind !== 'string') return false;
  let end = 0;
  while (kind[end] !== undefined && kind[end] !== ';') end++;
  let first = 0;
  while (first < end && (kind[first] === ' ' || kind[first] === '\t')) first++;
  while (end > first && (kind[end - 1] === ' ' || kind[end - 1] === '\t')) end--;
  const t = ascii_lower(string_slice(kind, first, end));
  return t === 'application/json' || (string_slice(t, 0, 12) === 'application/' && matches(JSON_KIND, t));
}

const TOO_LARGE = Symbol('too large');
const TIMED_OUT = Symbol('timed out');
const BROKEN = Symbol('broken');

/**
 * The reply's bytes, read a piece at a time and stopped once past MAX.
 * @param {any} response @param {number} max @param {() => boolean} late
 * @returns {Promise<Uint8Array | symbol>}
 */
async function read_body(response, max, late) {
  const reader = response.body?.getReader?.();
  if (!reader) return BROKEN;
  /** @type {Uint8Array[]} */
  const pieces = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!(value instanceof Uint8Array)) return BROKEN;
      total += value.length;
      if (total > max) {
        reader.cancel().catch(() => {});
        return TOO_LARGE;
      }
      push_own(pieces, value);
    }
  } catch (e) {
    return late() ? TIMED_OUT : BROKEN;
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (let i = 0; i < pieces.length; i++) {
    out.set(pieces[i], at);
    at += pieces[i].length;
  }
  return out;
}
