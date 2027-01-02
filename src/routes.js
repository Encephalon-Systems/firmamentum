// @ts-check
// Routing: the page shown chosen by the address, from a closed set of
// routes, each route's parameters checked by type. An address that names
// no route, or whose parameters are not of their types, is the route
// Not_Found: never a crash, never a page given the wrong kind of value.
//
//   const Site = routes('Site', {
//     Home:  '/',
//     About: '/about',
//     Post:  { path: '/posts/:Id', params: { Id: Positive } },
//   });
//   Site.match('/posts/12')       →  (Name => Post, Params => (Id => 12))
//   Site.href('Post', { Id: 12 }) →  '/posts/12'
//
// A route is a value of Site.Route, so a component's state can hold one;
// follow() keeps it in step with the browser's address.

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { brand } from './brand.js';
import { record } from './records.js';
import { enumeration, string_type } from './scalars.js';
import { h } from './ui.js';
import {
  freeze, is_frozen, own, own_keys, object_create, has_own, is_array, get_prototype, set_own, push_own,
  string_slice, cut_short, string_char_code_at, matches, to_number, map_get, OBJECT_PROTOTYPE,
  is_plain, set_has, set_add, map_set, copy_part, array_sort } from './primordials.js';

const DECODE = decodeURIComponent;
const ENCODE = encodeURIComponent;


const IDENTIFIER = /^[A-Za-z][A-Za-z0-9_]*$/;
const SEGMENT = /^[A-Za-z0-9._~!$&'()*+,;=@-]+$/;
const WHOLE = /^-?(0|[1-9][0-9]*)$/;
const NUMBER = /^-?(0|[1-9][0-9]*)(\.[0-9]+)?(e[+-]?[0-9]+)?$/;   //  1e-7, as href writes it

/**
 * Whether P is a path on this site: one /, then no / or \\ straight after
 * it, and no tab or line break anywhere, which a browser drops before it
 * reads the address (/<tab>/elsewhere.example). @param {string} p
 */
function on_this_site(p) {
  for (let i = 0; p[i] !== undefined; i++) {
    const c = string_char_code_at(p, i);
    if (c === 9 || c === 10 || c === 13) return false;
  }
  return p[0] === '/' && p[1] !== '/' && p[1] !== '\\';
}

/** The address text of a path: Path = '/posts/12?x#y' gives '/posts/12'. @param {string} s */
function path_part(s) {
  let end = 0;
  while (s[end] !== undefined && s[end] !== '?' && s[end] !== '#') end++;
  return string_slice(s, 0, end);
}

/** The segments of a path, '/a/b/' as ['a', 'b'] (a final / is not a segment). @param {string} p */
function segments(p) {
  /** @type {string[]} */
  const out = [];
  let word = '';
  for (let i = 1; i <= p.length; i++) {
    if (p[i] === undefined || p[i] === '/') {
      if (word !== '' || p[i] === '/') push_own(out, word);   //  between two slashes, an empty segment
      word = '';
    } else {
      word += p[i];
    }
  }
  return out;
}

/**
 * Whether an address can hold TEXT as one of its segments: not '' (two
 * slashes together, which at the front name another site), and not '.' or
 * '..', which a browser takes as steps and removes. @param {any} text
 */
function fits_a_segment(text) {
  return text !== '' && text !== '.' && text !== '..';
}

/**
 * A parameter's value from its text in the address, or undefined when it
 * is not one of its type. @param {any} type @param {string} text
 */
function param_of(type, text) {
  if (!fits_a_segment(text)) return undefined;
  let v;
  if (type.kind === 'range' || type.kind === 'modular') {
    if (!matches(WHOLE, text)) return undefined;
    v = to_number(text);
  } else if (type.kind === 'real') {
    if (!matches(NUMBER, text)) return undefined;
    v = to_number(text);
  } else {
    v = text;
  }
  return type.valid(v) ? v : undefined;
}

/**
 * A set of routes, by name (an Ada identifier): each a path ('/about') or
 * { path, params }, where a segment ':Name' is a parameter whose type
 * params gives (a range, modular, real, enumeration or string type). Text
 * an address cannot hold as a segment ('', '.' and '..') is refused.
 * Not_Found is the route of every other address; its parameter Path is
 * the address's path. Gives:
 *   Route                 the type of a route value: { Name, Params }
 *   Name                  the enumeration of the route names
 *   route(name, params?)  a route value, its parameters checked
 *   match(path)           the route an address's path names: where two fit,
 *                         the one whose path is plain text soonest
 *   href(route) or href(name, params?)   its address
 *   equal(a, b)
 * @param {string} name
 * @param {Record<string, string | { path: string, params?: Record<string, any> }>} table
 */
export function routes(name, table) {
  if (typeof name !== 'string' || !matches(IDENTIFIER, name)) throw new Program_Error('routes: the name must be an Ada identifier');
  if (!is_plain(table)) throw new Program_Error(`${name}: the routes must be a plain object`);
  const names = own_keys(table);
  if (names.length === 0) throw new Program_Error(`${name}: no routes`);
  /** @type {{ name: string, parts: { param: string | null, text: string }[], params: any }[]} */
  const list = [];
  /** @type {Map<string, any>} */
  const by_name = new Map();
  /** @type {string[]} */
  const literals = [];
  const shapes = new Set();
  for (let i = 0; i < names.length; i++) {
    const r = names[i];
    if (typeof r !== 'string' || !matches(IDENTIFIER, r)) throw new Program_Error(`${name}: ${String(r)} is not a route name`);
    if (r === 'Not_Found') throw new Program_Error(`${name}: Not_Found is the route of every other address`);
    const given = table[r];
    const spec = typeof given === 'string' ? { path: given } : given;
    if (!is_plain(spec)) throw new Program_Error(`${name}.${r}: a route is a path or { path, params }`);
    const keys = own_keys(spec);
    for (let k = 0; k < keys.length; k++) {
      if (keys[k] !== 'path' && keys[k] !== 'params') throw new Program_Error(`${name}.${r}: no part ${String(keys[k])}`);
    }
    const path = own(spec, 'path');
    if (typeof path !== 'string' || path[0] !== '/') throw new Program_Error(`${name}.${r}: the path must begin with /`);
    const given_params = own(spec, 'params') ?? {};
    if (!is_plain(given_params)) throw new Program_Error(`${name}.${r}: params must be a plain object`);
    /** @type {{ param: string | null, text: string }[]} */
    const parts = [];
    const seen = new Set();
    let shape = '';
    const segs = segments(path);
    for (let k = 0; k < segs.length; k++) {
      const seg = segs[k];
      if (seg[0] === ':') {
        const p = string_slice(seg, 1);
        if (!has_own(given_params, p)) throw new Program_Error(`${name}.${r}: no type for the parameter ${p}`);
        if (set_has(seen, p)) throw new Program_Error(`${name}.${r}: the parameter ${p} is used twice`);
        set_add(seen, p);
        push_own(parts, freeze({ param: p, text: '' }));
        shape += '/:';
      } else {
        if (!matches(SEGMENT, seg)) throw new Program_Error(`${name}.${r}: ${shown(seg)} is not a plain path segment`);
        push_own(parts, freeze({ param: null, text: seg }));
        shape += `/${seg}`;
      }
    }
    const declared = own_keys(given_params);
    for (let k = 0; k < declared.length; k++) {
      const p = declared[k];
      if (typeof p !== 'string' || !set_has(seen, p)) throw new Program_Error(`${name}.${r}: the parameter ${String(p)} is not in the path`);
      const t = given_params[p];
      const kind = t?.kind;
      if (!(kind === 'range' || kind === 'modular' || kind === 'real' || kind === 'enumeration' || kind === 'string')) {
        throw new Program_Error(`${name}.${r}.${p}: a parameter is a range, modular, real, enumeration or string type`);
      }
    }
    if (set_has(shapes, shape)) throw new Program_Error(`${name}.${r}: another route has the same path`);
    set_add(shapes, shape);
    const params = record(`${name}_${r}_Params`, { ...given_params });
    const entry = freeze({ name: r, parts: freeze(parts), params });
    push_own(list, entry);
    map_set(by_name, r, entry);
    push_own(literals, r);
  }
  // Addresses are tried with the plainest route first, whatever order they
  // were given in: /posts/new is the route that says "new", not /posts/:Id.
  const by_plainness = copy_part(list, 0, list.length);
  array_sort(by_plainness, (/** @type {any} */ a, /** @type {any} */ b) => {
    let d = a.parts.length - b.parts.length;   //  only paths as long as each other can fit one address
    for (let k = 0; d === 0 && k < a.parts.length; k++) d = (a.parts[k].param === null ? 0 : 1) - (b.parts[k].param === null ? 0 : 1);
    return d;
  });
  push_own(literals, 'Not_Found');
  const Not_Found_Params = record(`${name}_Not_Found_Params`, { Path: string_type(`${name}_Path`, { max: 2048 }) });
  map_set(by_name, 'Not_Found', freeze({ name: 'Not_Found', parts: freeze([]), params: Not_Found_Params }));
  const Name = enumeration(`${name}_Name`, literals);

  /** Why V is not a route, or null. @param {any} v */
  function why(v) {
    if (!is_plain(v) || !is_frozen(v)) return `${shown(v)} is not a route made by ${name}`;
    const keys = own_keys(v);
    if (keys.length !== 2 || !has_own(v, 'Name') || !has_own(v, 'Params')) return `${shown(v)} is not a route made by ${name}`;
    if (!Name.valid(v.Name)) return `${shown(v.Name)} is not one of its routes`;
    const entry = map_get(by_name, v.Name);
    if (!entry.params.valid(v.Params)) return `${v.Name}: its parameters are not right`;
    return unwritable(entry, v.Params);
  }

  /** Why no address can say these parameters of a route, or null. @param {any} entry @param {any} params */
  function unwritable(entry, params) {
    for (let k = 0; k < entry.parts.length; k++) {
      const p = entry.parts[k].param;
      if (p !== null && !fits_a_segment(params[p])) return `${entry.name}.${p}: ${shown(params[p])} cannot be part of an address`;
    }
    if (entry.parts.length === 0) return null;
    // Its address must lead back to it: an Id of "new" is no address of
    // /posts/:Id where /posts/new is a route of its own.
    const address = address_of(entry, params);
    const found = find(segments(address));
    if (found !== null && found.entry !== entry) return `${entry.name}: ${shown(address)} is the address of ${found.entry.name}`;
    return null;
  }

  /** The address of a route. @param {any} entry @param {any} params */
  function address_of(entry, params) {
    let out = '';
    for (let k = 0; k < entry.parts.length; k++) {
      const part = entry.parts[k];
      out += `/${part.param === null ? part.text : ENCODE('' + params[part.param])}`;
    }
    return out;
  }

  /**
   * The route whose address has the segments SEGS, and its parameters, or
   * null. @param {string[]} segs @returns {{ entry: any, params: any } | null}
   */
  function find(segs) {
    /** @type {string[]} */
    const decoded = [];
    for (let i = 0; i < segs.length; i++) {
      try {
        push_own(decoded, DECODE(segs[i]));
      } catch (e) {
        return null;   //  a broken %-escape
      }
    }
    for (let i = 0; i < by_plainness.length; i++) {
      const entry = by_plainness[i];
      if (entry.parts.length !== decoded.length) continue;
      const params = object_create(null);
      let ok = true;
      for (let k = 0; k < entry.parts.length && ok; k++) {
        const part = entry.parts[k];
        if (part.param === null) {
          ok = segs[k] === part.text;
        } else {
          const v = param_of(entry.params.field_type(part.param), decoded[k]);
          if (v === undefined) ok = false;
          else set_own(params, part.param, v);
        }
      }
      if (ok) return { entry, params };
    }
    return null;
  }

  const Route = brand(freeze({
    name: `${name}_Route`,
    kind: 'route',
    /** @param {any} v */
    check(v) {
      const r = why(v);
      if (r !== null) throw new Constraint_Error(`${name}_Route: ${r}`);
      return v;
    },
    /** @param {any} v */
    valid: (v) => why(v) === null,
    /** @param {any} v */
    image: (v) => `${Route.check(v).Name} ${map_get(by_name, v.Name).params.image(v.Params)}`,
    /** @param {any} a @param {any} b */
    equal: (a, b) => Route.check(a).Name === Route.check(b).Name && map_get(by_name, a.Name).params.equal(a.Params, b.Params),
    /** The record type of route R's parameters. @param {string} r */
    params_of: (r) => map_get(by_name, Name.check(r)).params,
    /** @param {string} r @param {any} params */
    make: (r, params) => route(r, params),
  }));

  /** @param {string} r @param {Record<string, any>} [params] */
  function route(r, params = {}) {
    Name.check(r);
    const entry = map_get(by_name, r);
    const made = entry.params.make(params);
    const reason = unwritable(entry, made);
    if (reason !== null) throw new Constraint_Error(`${name}: ${reason}`);
    return freeze({ Name: r, Params: made });
  }

  /** @param {any} path */
  function match(path) {
    if (typeof path !== 'string') throw new Constraint_Error(`${name}: ${shown(path)} is not a path`);
    const p = path_part(path);
    const not_found = () => route('Not_Found', { Path: cut_short(p, 2048) });
    if (p[0] !== '/') return not_found();
    const found = find(segments(p));
    return found === null ? not_found() : route(found.entry.name, found.params);
  }

  /** @param {any} r @param {Record<string, any>} [params] */
  function href(r, params) {
    const value = typeof r === 'string' ? route(r, params) : Route.check(r);
    // A path that came from outside goes only where it says on this site:
    // never //elsewhere.example, which a browser reads as another site.
    if (value.Name === 'Not_Found') return on_this_site(value.Params.Path) ? value.Params.Path : '/';
    const entry = map_get(by_name, value.Name);
    return entry.parts.length === 0 ? '/' : address_of(entry, value.Params);
  }

  return freeze({ name, kind: 'routes', Route, Name, route, match, href, equal: Route.equal });
}

/**
 * Keep a route in step with the browser's address: ON_ROUTE(route) is
 * called at once with the address's route, and again whenever it changes
 * (back, forward, or go). Options:
 *   window   the window to follow (by default the page's)
 *   hash     true to keep the route after # (for a site served as files,
 *            where every address must be the same page)
 * Gives { go(route), link(route, attrs, ...children), current(), stop() }:
 * go moves to a route as a link would; link is an <a> that goes there
 * without loading the page again (a new tab, or a modified click, still
 * loads it).
 * @param {any} site
 * @param {(route: any) => void} on_route
 * @param {{ window?: any, hash?: boolean }} [options]
 */
export function follow(site, on_route, options = {}) {
  if (site?.kind !== 'routes' || !is_frozen(site)) throw new Program_Error('follow takes the routes routes() made');
  if (typeof on_route !== 'function') throw new Program_Error('follow: on_route must be a function');
  if (!is_plain(options)) throw new Program_Error('follow: the options must be a plain object');
  const keys = own_keys(options);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i] !== 'window' && keys[i] !== 'hash') throw new Program_Error(`follow: no option ${String(keys[i])}`);
  }
  const win = own(options, 'window') ?? globalThis.window;
  const hash = own(options, 'hash') ?? false;
  if (typeof hash !== 'boolean') throw new Program_Error('follow: hash must be true or false');
  if (!win?.location || !win.history || typeof win.addEventListener !== 'function') throw new Program_Error('follow needs a window');
  const read = () => {
    if (!hash) return site.match(win.location.pathname);
    const h = win.location.hash;
    return site.match(h[0] === '#' && h[1] === '/' ? string_slice(h, 1) : '/');
  };
  let current = read();
  let stopped = false;
  const changed = () => {
    current = read();
    on_route(current);
  };
  const event = hash ? 'hashchange' : 'popstate';
  win.addEventListener(event, changed);
  on_route(current);
  /** @param {any} r */
  const address = (r) => (hash ? `#${site.href(r)}` : site.href(r));
  const api = freeze({
    /** @param {any} r */
    go(r) {
      site.Route.check(r);
      if (stopped) throw new Program_Error('follow: stopped');
      if (hash) {
        win.location.hash = string_slice(address(r), 1);   //  hashchange follows
        return;
      }
      win.history.pushState(null, '', address(r));
      changed();
    },
    /**
     * @param {any} r @param {Record<string, any> | null} [attrs] @param {...any} children
     */
    link(r, attrs = null, ...children) {
      site.Route.check(r);
      const given = attrs ?? {};
      if (!is_plain(given)) throw new Program_Error('link: the attributes must be a plain object');
      if (has_own(given, 'href') || has_own(given, 'on_click')) throw new Program_Error('link makes its own href and on_click');
      return h('a', {
        ...given,
        href: address(r),
        'aria-current': site.equal(r, current) ? 'page' : false,
        on_click: (/** @type {any} */ e) => {
          // A new tab, a download, a middle click: as the browser would.
          if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          if (has_own(given, 'target') || has_own(given, 'download')) return;
          e.preventDefault();
          api.go(r);
        },
      }, ...children);
    },
    current: () => current,
    stop() {
      if (stopped) return;
      stopped = true;
      win.removeEventListener(event, changed);
    },
  });
  return api;
}
