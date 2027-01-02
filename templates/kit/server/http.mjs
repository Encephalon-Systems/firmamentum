// The site's server: its files, the kit's page code, and the API, with the
// strict headers on every reply. No dependencies: Node's own http.
//
// What it refuses, before any feature sees a request:
// - a POST from another site: its Origin must be the site's own, and its
//   body JSON (which a form on another site cannot send);
// - a body over 256 KB, a request slower than 15 seconds, a query value
//   over 500 characters;
// - more than 600 requests a minute from one address;
// - any file not on the list of kinds, in a hidden folder, in the data
//   folder, or any JSON at all: site.json is the server's, and a copy of
//   the data folder put beside it under another name is everyone's secrets.
// Every request body is read into its type before a handler sees it.

import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { readFile } from 'node:fs/promises';
import { join, normalize, extname, sep, resolve } from 'node:path';
import { from_json, to_json } from '../firmamentum/index.js';
import { Outcome } from '../shared/types.js';

/** A request refused for a reason the visitor may read. */
export class Refusal extends Error {
  /** @param {string} problem @param {number} [status] */
  constructor(problem, status = 403) {
    super(problem);
    this.status = status;
  }
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.ico': 'image/x-icon', '.svg': 'image/svg+xml',
};

const POLICY = [
  "default-src 'none'", "script-src 'self'", "style-src 'self'", "img-src 'self' data:", "connect-src 'self'",
  "font-src 'self'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
  "require-trusted-types-for 'script'", "trusted-types 'none'",
].join('; ');

const BODY_MOST = 256 * 1024;   //  the longest letter, 50,000 characters of up to four bytes, and room
const QUERY_MOST = 500;
const PER_MINUTE = 600;

/**
 * The API's table: features add their routes to it.
 */
export function api_table() {
  /** @type {Map<string, { method: string, type: any, handler: Function }>} */
  const routes = new Map();
  return Object.freeze({
    routes,
    /** GET PATH answers HANDLER(ctx), a value of TYPE. @param {string} path @param {any} type @param {Function} handler */
    get(path, type, handler) {
      if (routes.has(path)) throw new Error(`api: ${path} twice`);
      routes.set(path, { method: 'GET', type, handler });
    },
    /** POST PATH takes a body of TYPE; HANDLER(ctx, body) answers an Outcome. @param {string} path @param {any} type @param {Function} handler */
    post(path, type, handler) {
      if (routes.has(path)) throw new Error(`api: ${path} twice`);
      routes.set(path, { method: 'POST', type, handler });
    },
  });
}

/**
 * The server for a site.
 * @param {{ site_folder: string, kit_folder: string, origin: string, api: any, accounts: any, behind_proxy?: boolean, log?: (s: string) => void }} o
 */
export function make_server(o) {
  const site_folder = resolve(o.site_folder);
  const kit_folder = resolve(o.kit_folder);
  const secure = o.origin.startsWith('https://');
  const cookie = secure ? '__Host-sid' : 'sid';
  const headers = {
    'Content-Security-Policy': POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    'X-Frame-Options': 'DENY',
    ...(secure ? { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' } : {}),
  };
  /** @type {Map<string, { count: number, until: number }>} */
  const counts = new Map();
  const log = o.log ?? ((s) => console.error(s));

  /** @param {import('node:http').ServerResponse} res @param {number} status @param {any} body @param {Record<string, string | string[]>} [more] */
  const send_json = (res, status, body, more = {}) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...more });
    res.end(typeof body === 'string' ? body : to_json(Outcome, body));   //  a value already made JSON, or an Outcome
  };

  const server = createServer(async (req, res) => {
    const address = visitor_of(req, o.behind_proxy === true);
    const ip = home_of(address, 4);
    const t = Date.now();
    let c = counts.get(ip);
    if (!c || c.until <= t) c = { count: 0, until: t + 60_000 };
    c.count++;
    counts.set(ip, c);
    drop_oldest(counts, 50_000);
    if (c.count > PER_MINUTE) {
      res.writeHead(429, { ...headers, 'Retry-After': '60' }).end();
      return;
    }
    let url;
    try {
      url = new URL(req.url ?? '/', 'http://site');
    } catch {
      res.writeHead(400, headers).end();
      return;
    }
    try {
      if (url.pathname.startsWith('/api/')) await api(req, res, url, ip, home_of(address, 3));
      else await file(req, res, url.pathname);
    } catch (e) {
      if (e?.code === 'ECONNRESET' && !req.complete) return;   //  the visitor broke off: nothing went wrong here, and nobody is there to answer
      log(`${req.method} ${url.pathname}: ${e && e.stack || e}`);
      if (!res.headersSent) send_json(res, 500, Outcome.make({ Ok: false, Problem: 'Something went wrong on the server.' }));
      else res.end();
    }
  });
  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {URL} url @param {string} ip @param {string} network */
  async function api(req, res, url, ip, network) {
    const route = o.api.routes.get(url.pathname);
    if (!route) return send_json(res, 404, Outcome.make({ Ok: false, Problem: 'There is no such thing here.' }));
    if (req.method !== route.method) return send_json(res, 405, Outcome.make({ Ok: false, Problem: 'Not that way.' }), { Allow: route.method });
    let query;
    try {
      query = query_of(url);
    } catch (e) {
      return send_json(res, 400, Outcome.make({ Ok: false, Problem: /** @type {Error} */ (e).message }));
    }
    const token = cookies(req.headers.cookie)[cookie];
    /** @type {string[]} */
    const set_cookie = [];
    const ctx = {
      ip,        //  who to count: one home, however many addresses it has
      network,   //  the same, wider: what a provider may give one customer
      token,
      me: o.accounts.from_cookie(token),
      query,
      /** @param {string | null} t */
      set_session(t) {
        const base = `${cookie}=${t ?? ''}; Path=/; HttpOnly; SameSite=Strict${secure ? '; Secure' : ''}`;
        set_cookie.push(t === null ? `${base}; Max-Age=0` : `${base}; Max-Age=${30 * 86400}`);
      },
    };
    if (route.method === 'GET') {
      try {
        const value = await route.handler(ctx);
        return send_json(res, 200, to_json(route.type, route.type.check(value)));
      } catch (e) {
        if (e instanceof Refusal) return send_json(res, e.status, Outcome.make({ Ok: false, Problem: e.message }));
        throw e;
      }
    }
    // A POST: only from the site's own pages.
    if (req.headers.origin !== o.origin) return send_json(res, 403, Outcome.make({ Ok: false, Problem: 'Not from this site.' }));
    const kind = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    if (kind !== 'application/json') return send_json(res, 415, Outcome.make({ Ok: false, Problem: 'Send JSON.' }));
    const bytes = await body_of(req);
    if (bytes === null) return send_json(res, 413, Outcome.make({ Ok: false, Problem: 'That is too long.' }));
    let body;
    try {
      body = from_json(route.type, JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
    } catch (e) {
      return send_json(res, 400, Outcome.make({ Ok: false, Problem: problem_of(e) }));
    }
    // Who is asking, as of now: the body may have taken a while to come,
    // and the account been changed or deleted since the request began.
    ctx.me = o.accounts.from_cookie(token);
    let outcome;
    try {
      outcome = Outcome.check(await route.handler(ctx, body));
    } catch (e) {
      if (!(e instanceof Refusal)) throw e;
      outcome = Outcome.make({ Ok: false, Problem: e.message });
    }
    return send_json(res, 200, to_json(Outcome, outcome), set_cookie.length ? { 'Set-Cookie': set_cookie } : {});
  }

  /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {string} pathname */
  async function file(req, res, pathname) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { ...headers, Allow: 'GET, HEAD' }).end();
      return;
    }
    let path;
    try {
      path = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400, headers).end();
      return;
    }
    if (path.endsWith('/')) path += 'index.html';
    // Each part of the decoded path is a plain name, or nothing is served:
    // an empty one (/%2Fdata/...) would hide the folder's name from the
    // checks below, and a disc may take "data." or "data:x" for "data".
    const parts = path.split('/').slice(1);
    if (/[\\\0:]/.test(path) || parts.some((p) => p === '' || p.startsWith('.') || /[. ]$/.test(p))) return not_found(res);
    // Whatever its case: some discs do not tell data from DATA.
    const first = parts[0].toLowerCase();
    let folder = site_folder;
    let rest = path;
    if (path.startsWith('/kit/')) {
      rest = path.slice('/kit'.length);
      folder = kit_folder;
      // Only what pages run: never the server's own code.
      if (!/^\/(client|shared|firmamentum)\//.test(rest)) return not_found(res);
    } else if (first === 'data' || first === 'kit') {
      return not_found(res);
    }
    const type = TYPES[/** @type {keyof typeof TYPES} */ (extname(rest).toLowerCase())];
    if (!type) return not_found(res);
    const target = join(folder, normalize(rest));
    if (!target.startsWith(folder + sep)) return not_found(res);
    let data;
    try {
      data = await readFile(target);
    } catch {
      return not_found(res);
    }
    res.writeHead(200, { ...headers, 'Content-Type': type, 'Cache-Control': 'no-cache' });
    res.end(req.method === 'HEAD' ? undefined : data);
  }

  /** @param {import('node:http').ServerResponse} res */
  function not_found(res) {
    res.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
  }

  return server;
}

/**
 * The address a request comes from. Behind a web server, every connection
 * is that server's: the visitor's address is the last one in
 * X-Forwarded-For, which that server wrote (any before it, the visitor may
 * have made up). Without one, that header is anyone's to write, and is not
 * read.
 * @param {import('node:http').IncomingMessage} req @param {boolean} behind_proxy
 */
function visitor_of(req, behind_proxy) {
  const own = req.socket.remoteAddress ?? '';
  if (!behind_proxy) return own;
  const last = String(req.headers['x-forwarded-for'] ?? '').split(',').pop()?.trim() ?? '';
  return isIP(last) ? last : own;
}

/**
 * ADDRESS as one to count by. An IPv6 home has more addresses than could
 * ever be counted, all with the same beginning: its first GROUPS groups of
 * sixteen bits (4 are one home's network; 3, the most one customer is
 * usually given). An IPv4 address is itself, also when written as IPv6.
 * @param {string} address @param {number} groups
 */
export function home_of(address, groups) {
  const plain = address.split('%')[0];
  if (isIP(plain) !== 6) return address;
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(plain);
  if (mapped) return mapped[1];
  const [front, back] = new URL(`http://[${plain}]/`).hostname.slice(1, -1).split('::');   //  written the one shortest way
  const first = front === '' ? [] : front.split(':');
  const last = back === undefined || back === '' ? [] : back.split(':');
  const all = back === undefined ? first : [...first, ...Array(8 - first.length - last.length).fill('0'), ...last];
  return `${all.slice(0, groups).join(':')}::/${groups * 16}`;
}

/** Keep MAP to MOST entries, dropping those put in first. @param {Map<any, any>} map @param {number} most */
export function drop_oldest(map, most) {
  for (const k of map.keys()) {
    if (map.size <= most) return;
    map.delete(k);
  }
}

/** The body's bytes, or null past the limit. @param {import('node:http').IncomingMessage} req */
async function body_of(req) {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > BODY_MOST) return null;
  /** @type {Buffer[]} */
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > BODY_MOST) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/** The query's values, each at most 500 characters; a name given twice is refused. @param {URL} url */
function query_of(url) {
  /** @type {Record<string, string>} */
  const q = Object.create(null);
  for (const [k, v] of url.searchParams) {
    if (k in q || v.length > QUERY_MOST) throw new Refusal('That address is not right.', 400);
    q[k] = v;
  }
  return Object.freeze(q);
}

/** The cookies of a Cookie header. @param {string | undefined} header */
function cookies(header) {
  /** @type {Record<string, string>} */
  const out = Object.create(null);
  if (typeof header !== 'string' || header.length > 4096) return out;
  for (const part of header.split(';')) {
    const at = part.indexOf('=');
    if (at > 0) out[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return out;
}

/** What to tell a visitor about a body that did not fit its type. @param {any} e */
function problem_of(e) {
  const m = String(e && e.message || '');
  if (/longer than|more than/.test(m)) return 'Something is too long.';
  if (/shorter than|is empty/.test(m)) return 'Something is missing.';
  return 'That request is not right.';
}
