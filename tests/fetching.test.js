import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Program_Error, Constraint_Error, record, list_type, string_type, Natural, fetcher, Fetch_Error, to_json } from '../src/index.js';

const Notice = record('Fetched_Notice', { Id: Natural, Title: string_type('Fetched_Title', { max: 50 }) });
const Notices = list_type('Fetched_Notices', Notice, { max: 3 });

/** A server: each request answered by ANSWER(url, init). */
function server(answer) {
  /** @type {{ url: string, init: any }[]} */
  const seen = [];
  const fetch = async (/** @type {string} */ url, /** @type {any} */ init) => {
    seen.push({ url, init });
    return answer(url, init);
  };
  return { fetch, seen };
}

const json = (/** @type {any} */ v, status = 200, headers = {}) =>
  new Response(typeof v === 'string' ? v : JSON.stringify(v), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** Timers moved by hand. */
function clock() {
  /** @type {Map<number, Function>} */
  const pending = new Map();
  let id = 0;
  return {
    pending,
    timers: {
      set_timeout: (/** @type {Function} */ f) => {
        pending.set(++id, f);
        return id;
      },
      clear_timeout: (/** @type {number} */ n) => pending.delete(n),
    },
    fire() {
      for (const [n, f] of [...pending]) {
        pending.delete(n);
        f();
      }
    },
  };
}

const API = 'https://api.example.org/v1/';

test('a reply is a checked value, or a Fetch_Error saying why not', async () => {
  const { fetch, seen } = server(() => json([{ Id: 1, Title: 'Hello' }]));
  const api = fetcher({ allow: [API], fetch, base: 'https://site.example.org/' });
  const r = await api.get('https://api.example.org/v1/notices', Notices);
  A.equal(r.ok, true);
  A.equal(r.value[0].Title, 'Hello');
  A.ok(Notices.valid(r.value) && Object.isFrozen(r));
  A.equal(seen[0].init.method, 'GET');
  A.equal(seen[0].init.redirect, 'error');
  A.equal(seen[0].init.credentials, 'omit');
  A.deepEqual({ ...seen[0].init.headers }, { Accept: 'application/json' });
  A.equal('body' in seen[0].init, false);
  A.equal(Object.getPrototypeOf(seen[0].init), null, 'nothing a polluted prototype lends reaches the request');
  A.equal(seen[0].init.referrerPolicy, 'no-referrer');
});

/** @param {any} r @param {string} kind @param {number} [status] */
const failed = (r, kind, status = 0) => {
  A.equal(r.ok, false);
  A.ok(Fetch_Error.valid(r.error));
  A.equal(r.error.Kind, kind, r.error.Detail);
  A.equal(r.error.Status, status);
  return r.error.Detail;
};

test('only allowed addresses are fetched', async () => {
  const { fetch, seen } = server(() => json([]));
  const api = fetcher({ allow: [API, 'https://other.example.org', 'https://one.example.org/exactly'], fetch, base: 'https://api.example.org/v1/page' });
  A.ok(api.allows('notices'), 'relative to the base');
  A.ok(api.allows('https://api.example.org/v1/'));
  A.ok(api.allows('https://other.example.org/anything/at/all'));
  A.ok(api.allows('https://one.example.org/exactly'));
  A.ok(!api.allows('https://one.example.org/exactly/more'));
  A.ok(!api.allows('https://one.example.org/exactlyx'));
  A.ok(!api.allows('https://api.example.org/v2/'));
  A.ok(!api.allows('https://api.example.org/v1/../v2/x'), 'dot segments are read first');
  A.ok(!api.allows('https://api.example.org.evil.example/v1/'));
  A.ok(!api.allows('https://user:pw@api.example.org/v1/'));
  A.ok(!api.allows('javascript:alert(1)'));
  A.ok(!api.allows('https://api.example.org/v1/..%2Fadmin'), 'an escaped slash');
  A.ok(!api.allows('https://api.example.org/v1/%2e%2E/admin'), 'escaped dots');
  A.ok(!api.allows('https://api.example.org/v1/..%5cadmin'), 'an escaped backslash');
  A.ok(api.allows('https://api.example.org/v1/caf%C3%A9'), 'other escapes are fine');
  A.ok(api.allows('https://api.example.org/v1/100%'), 'a lone % is fine');
  A.ok(api.allows('https://api.example.org/v1/a%2'), 'and a short one');
  A.ok(!api.allows('http://[bad'));
  A.ok(!api.allows(7));
  const d = failed(await api.get('https://evil.example/', Notices), 'Refused');
  A.match(d, /not an address this page may fetch/);
  A.equal(seen.length, 0, 'nothing is sent');
  const no_base = fetcher({ allow: [API], fetch });
  A.ok(!no_base.allows('notices'), 'outside a page, a relative address is nothing');
  A.ok(no_base.allows(`${API}x`));
});

test('statuses, kinds and shapes that are not right', async () => {
  const replies = {
    'status': () => json({ x: 1 }, 404),
    'odd-status': () => ({ status: 1200, headers: new Headers() }),
    'no-status': () => ({ headers: new Headers() }),
    'html': () => new Response('<p>hi</p>', { headers: { 'Content-Type': 'text/html' } }),
    'no-type': () => new Response('[]'),
    'bad-json': () => json('[1,'),
    'shape': () => json([{ Id: -1, Title: 'x' }]),
    'too-many': () => json([1, 2, 3, 4]),
    'not-utf8': () => new Response(new Uint8Array([0x5b, 0xff, 0x5d]), { headers: { 'Content-Type': 'application/json' } }),
    'problem': () => json([], 200, { 'Content-Type': 'application/problem+JSON; charset=utf-8' }),
    'spaced': () => json([], 200, { 'Content-Type': ' Application/JSON ; charset=utf-8' }),
    'plus-only': () => json([], 200, { 'Content-Type': 'application/+json' }),
    'json-text': () => json([], 200, { 'Content-Type': 'text/jsonx' }),
    'no-body': () => ({ status: 200, headers: new Headers({ 'Content-Type': 'application/json' }), body: null }),
  };
  const { fetch } = server((url) => replies[url.slice(API.length)]());
  const api = fetcher({ allow: [API], fetch });
  failed(await api.get(`${API}status`, Notices), 'Status', 404);
  failed(await api.get(`${API}odd-status`, Notices), 'Status', 0);
  failed(await api.get(`${API}no-status`, Notices), 'Status', 0);
  A.match(failed(await api.get(`${API}html`, Notices), 'Not_Json', 200), /text\/html/);
  failed(await api.get(`${API}no-type`, Notices), 'Not_Json', 200);
  A.match(failed(await api.get(`${API}bad-json`, Notices), 'Not_Json', 200), /not JSON/);
  A.match(failed(await api.get(`${API}shape`, Notices), 'Wrong_Shape', 200), /Fetched_Notices\[0\]\.Id/);
  A.match(failed(await api.get(`${API}too-many`, Notices), 'Wrong_Shape', 200), /more than 3/);
  A.match(failed(await api.get(`${API}not-utf8`, Notices), 'Not_Json', 200), /UTF-8/);
  A.equal((await api.get(`${API}problem`, Notices)).ok, true);
  A.equal((await api.get(`${API}spaced`, Notices)).ok, true);
  failed(await api.get(`${API}plus-only`, Notices), 'Not_Json', 200);
  failed(await api.get(`${API}json-text`, Notices), 'Not_Json', 200);
  A.match(failed(await api.get(`${API}no-body`, Notices), 'Network', 200), /broke off/);
});

test('a reply past the limit is stopped as it comes', async () => {
  let pulled = 0;
  let cancelled = false;
  const endless = () => new Response(new ReadableStream({
    pull(c) {
      pulled++;
      c.enqueue(new Uint8Array(400).fill(0x20));
    },
    cancel() {
      cancelled = true;
    },
  }), { headers: { 'Content-Type': 'application/json' } });
  const api = fetcher({ allow: [API], fetch: async () => endless(), max_bytes: 1000 });
  A.match(failed(await api.get(`${API}x`, Notices), 'Too_Large', 200), /more than 1000 bytes/);
  A.ok(pulled <= 4, `read ${pulled} pieces`);
  A.ok(cancelled);
  const told = fetcher({ allow: [API], fetch: async () => json([], 200, { 'Content-Length': '5000' }), max_bytes: 1000 });
  A.match(failed(await told.get(`${API}x`, Notices), 'Too_Large', 200), /5000 bytes/);
  const exact = fetcher({ allow: [API], fetch: async () => json('[]'), max_bytes: 2 });
  A.equal((await exact.get(`${API}x`, Notices)).ok, true, 'exactly the limit is allowed');
  const odd = fetcher({ allow: [API], fetch: async () => ({ status: 200, headers: new Headers({ 'Content-Type': 'application/json' }), body: { getReader: () => ({ read: async () => ({ done: false, value: 'text' }) }) } }) });
  failed(await odd.get(`${API}x`, Notices), 'Network', 200);
});

test('no reply in time is Timed_Out, at whatever stage', async () => {
  const c = clock();
  // The server never answers until the request is stopped.
  const never = (/** @type {string} */ _u, /** @type {any} */ init) => new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(new Error('aborted'))));
  const api = fetcher({ allow: [API], fetch: never, timers: c.timers, timeout_ms: 50 });
  const waiting = api.get(`${API}x`, Notices);
  await Promise.resolve();
  c.fire();
  A.match(failed(await waiting, 'Timed_Out'), /within 50 ms/);
  // It answers, then the body stalls.
  const stalled = async (/** @type {string} */ _u, /** @type {any} */ init) => new Response(new ReadableStream({
    start(ctl) {
      ctl.enqueue(new TextEncoder().encode('[1'));
      init.signal.addEventListener('abort', () => ctl.error(new Error('aborted')));
    },
  }), { headers: { 'Content-Type': 'application/json' } });
  const slow = fetcher({ allow: [API], fetch: stalled, timers: c.timers, timeout_ms: 50 });
  const half = slow.get(`${API}x`, Notices);
  for (let i = 0; i < 10; i++) await Promise.resolve();
  c.fire();
  A.match(failed(await half, 'Timed_Out', 200), /no whole reply/);
  A.equal(c.pending.size, 0, 'every timer is cleared');
  // A body that breaks off by itself is Network.
  const broken = async () => new Response(new ReadableStream({ start(ctl) { ctl.error(new Error('reset')); } }), { headers: { 'Content-Type': 'application/json' } });
  failed(await fetcher({ allow: [API], fetch: broken, timers: c.timers }).get(`${API}x`, Notices), 'Network', 200);
  // As does no reply at all.
  const offline = async () => {
    throw new TypeError('Failed to fetch');
  };
  A.match(failed(await fetcher({ allow: [API], fetch: offline, timers: c.timers }).get(`${API}x`, Notices), 'Network'), /Failed to fetch/);
  const odd = async () => {
    throw 'a string';
  };
  A.match(failed(await fetcher({ allow: [API], fetch: odd, timers: c.timers }).get(`${API}x`, Notices), 'Network'), /a string/);
  A.equal(c.pending.size, 0);
});

test('sending a value as JSON', async () => {
  const { fetch, seen } = server((_url, init) => (init.method === 'DELETE' ? new Response(null, { status: 204 }) : json({ Id: 2, Title: 'Made' }, 201)));
  const api = fetcher({ allow: [API], fetch, credentials: 'same-origin' });
  const made = await api.send('POST', `${API}notices`, Notice, Notice.make({ Id: 0, Title: 'New' }), Notice);
  A.equal(made.ok, true);
  A.equal(made.value.Id, 2);
  A.equal(seen[0].init.body, to_json(Notice, Notice.make({ Id: 0, Title: 'New' })));
  A.equal(seen[0].init.headers['Content-Type'], 'application/json');
  A.equal(seen[0].init.credentials, 'same-origin');
  const gone = await api.send('DELETE', `${API}notices/2`, Notice, Notice.make({ Id: 2, Title: 'Made' }), null);
  A.deepEqual({ ...gone }, { ok: true, value: null });
  const ignored = await api.send('PUT', `${API}notices/2`, Notice, Notice.make({ Id: 2, Title: 'Made' }), null);
  A.deepEqual({ ...ignored }, { ok: true, value: null }, 'a JSON reply not wanted is read and dropped');
  const empty_but_wanted = fetcher({ allow: [API], fetch: async () => new Response(null, { status: 204 }) });
  failed(await empty_but_wanted.send('PATCH', `${API}x`, Notice, Notice.make({ Id: 2, Title: 'M' }), Notice), 'Not_Json', 204);
  A.throws(() => api.send('GET', `${API}x`, Notice, {}, Notice), /no method "GET"/);
  A.throws(() => api.send('POST', `${API}x`, {}, {}, Notice), /the type of what it sends/);
  A.throws(() => api.send('POST', `${API}x`, Notice, { Id: -1, Title: 'x' }, Notice), Constraint_Error);
  A.throws(() => api.send('POST', `${API}x`, Notice, Notice.make({ Id: 1, Title: 'x' }), {}), /the type of its reply/);
  A.throws(() => api.get(`${API}x`, undefined), /the type of its reply/);
});

test('a long reason is cut to fit', async () => {
  const api = fetcher({ allow: [API], fetch: async () => { throw new Error('x'.repeat(900)); } });
  const d = failed(await api.get(`${API}x`, Notices), 'Network');
  A.equal(d.length, 500);
  A.ok(d.endsWith('...'));
});

test('a fetcher refuses options that are not right', () => {
  const fetch = async () => json([]);
  A.throws(() => fetcher(null), /the options must be a plain object/);
  A.throws(() => fetcher({ allow: [API], fetch, nope: 1 }), /no option nope/);
  A.throws(() => fetcher({ fetch }), /allow must list/);
  A.throws(() => fetcher({ allow: [], fetch }), /allow must list/);
  A.throws(() => fetcher({ allow: 'https://a.example/', fetch }), /allow must list/);
  A.throws(() => fetcher({ allow: ['/relative/'], fetch }), /is not a whole address/);
  A.throws(() => fetcher({ allow: ['ftp://a.example/'], fetch }), /must be an http or https address/);
  A.throws(() => fetcher({ allow: ['https://u:p@a.example/'], fetch }), /without a query, fragment or user/);
  A.throws(() => fetcher({ allow: ['https://u@a.example/'], fetch }), /user/);
  A.throws(() => fetcher({ allow: ['https://a.example/?q'], fetch }), /query/);
  A.throws(() => fetcher({ allow: ['https://a.example/#f'], fetch }), /fragment/);
  A.ok(fetcher({ allow: ['http://a.example/'], fetch }).allows('http://a.example/x'));
  A.throws(() => fetcher({ allow: [API], fetch, timeout_ms: 0 }), /timeout_ms/);
  A.throws(() => fetcher({ allow: [API], fetch, timeout_ms: 1.5 }), /timeout_ms/);
  A.throws(() => fetcher({ allow: [API], fetch, max_bytes: -1 }), /max_bytes/);
  A.throws(() => fetcher({ allow: [API], fetch, credentials: 'all' }), /no credentials "all"/);
  A.throws(() => fetcher({ allow: [API], fetch: 'fetch' }), /no fetch to use/);
  A.throws(() => fetcher({ allow: [API], fetch, timers: {} }), /set_timeout and clear_timeout/);
  A.throws(() => fetcher({ allow: [API], fetch, timers: { set_timeout() {} } }), /set_timeout and clear_timeout/);
  A.ok(fetcher({ allow: [API] }).allows(`${API}x`), "the page's own fetch by default");
  A.ok(Program_Error);
});

test('the default timers run', async () => {
  const api = fetcher({ allow: [API], fetch: async () => json([]) });
  A.equal((await api.get(`${API}x`, Notices)).ok, true);
});
