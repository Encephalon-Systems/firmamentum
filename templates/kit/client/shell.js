// @ts-check
// The page's frame: it asks the server about the site and who is signed
// in, follows the address, and shows one page at a time below the header.
// Each page module says which routes it draws and how to load them.

import {
  mount, fetcher, routes, follow, record, string_type, lock_builtins, Positive, Natural,
} from '../firmamentum/index.js';
import { Me, Public_Site, Outcome, Category_Key, Name, Folder } from '../shared/types.js';

/** Every page of every template. A route whose feature is off shows "not found". */
export const Site_Routes = routes('Pages', {
  Home: '/',
  Sign_In: '/sign-in',
  Sign_Up: '/sign-up',
  Account: '/account',
  Forum: '/forum',
  Category: { path: '/forum/:Key/:Page', params: { Key: Category_Key, Page: Positive } },
  Topic: { path: '/topic/:Id/:Page', params: { Id: Positive, Page: Positive } },
  Feed: { path: '/feed/:Before', params: { Before: Natural } },
  Everyone: { path: '/everyone/:Before', params: { Before: Natural } },
  Person: { path: '/people/:Name/:Before', params: { Name, Before: Natural } },
  Mailbox: { path: '/mail/:Folder/:Page', params: { Folder, Page: Positive } },
  Letter: { path: '/letter/:Id', params: { Id: Positive } },
  Compose: '/compose',
});

const api = fetcher({ allow: [`${location.origin}/api/`], credentials: 'same-origin', timeout_ms: 15_000, max_bytes: 16_000_000 });   //  a full thread of comments fits

/** What every page may use. Set once the site is known. */
export const app = {
  /** @type {any} */ site: null,
  /** @type {any} */ me: null,
  /** @type {any} */ router: null,
  /** Goes up by one with each page shown: whether the visitor has moved on. */
  shown: 0,
  /**
   * Bring the page up to date where it stands, keeping what is typed in it.
   * Gives '' when done, else what to tell the visitor.
   * @type {() => Promise<string>}
   */
  reload: async () => '',
  /** Show the page for the present address again, as if just opened. @type {() => void} */
  show_again: () => {},
  /**
   * Ask who is signed in again, then show the page again; with KEEP, bring
   * it up to date as reload does.
   * @type {(keep?: boolean) => Promise<string>}
   */
  refresh_me: async () => '',
  /** GET PATH as a value of TYPE: { ok, value } or { ok: false, problem }. @param {string} path @param {any} type */
  async get(path, type) {
    const r = await api.get(path, type);
    return r.ok ? r : { ok: false, problem: problem_of(r.error) };
  },
  /** POST VALUE of TYPE to PATH: an Outcome, never a throw. @param {string} path @param {any} type @param {any} value */
  async act(path, type, value) {
    const r = await api.send('POST', path, type, value, Outcome);
    return r.ok ? r.value : Outcome.make({ Ok: false, Problem: problem_of(r.error) });
  },
  /** Whether ROUTE is the present address. @param {any} route */
  at: (route) => Site_Routes.equal(route, app.router.current()),
  /** Go to ROUTE; to the page already shown, load it afresh. @param {any} route */
  go: (route) => (app.at(route) ? app.show_again() : app.router.go(route)),
  /** @param {string} name @param {Record<string, any>} [params] */
  route: (name, params) => Site_Routes.route(name, params),
  /** An <a> to the route NAME. @param {string} name @param {Record<string, any> | null} params @param {...any} children */
  link: (name, params, ...children) => app.router.link(Site_Routes.route(name, params ?? undefined), {}, ...children),
};

/** What to say when something was done but the page could not show it. */
export const NOT_REFRESHED = 'That was done, but this page could not be brought up to date. Load it again to see it.';

/** Words for a visitor about a failed request. @param {any} e */
function problem_of(e) {
  if (e.Kind === 'Status' && e.Status === 403) return 'Sign in first.';
  if (e.Kind === 'Status' && e.Status === 404) return 'That is not here.';
  if (e.Kind === 'Status' && e.Status === 429) return 'That is enough for now. Try again in a while.';
  if (e.Kind === 'Timed_Out' || e.Kind === 'Network') return 'The site cannot be reached. Try again.';
  return 'Something went wrong. Try again.';
}

/**
 * Start the site in the page: HEADER and MAIN are its elements, PAGES the
 * page modules: each { routes: [names], feature?: name, load(route) ->
 * { ok, component, props } or { ok: false, problem } }.
 * @param {{ header: Element, main: Element, footer?: Element, pages: any[], Header: any, Problem_Page: any }} o
 */
export async function start(o) {
  lock_builtins();
  const site = await app.get('/api/site', Public_Site);
  if (!site.ok) {
    mount(o.Problem_Page, { Problem: 'The site cannot be reached. Try again later.' }, o.main);
    return;
  }
  app.site = site.value;
  document.title = app.site.Title;
  /** @type {any} */
  let header = null;   //  drawn with the first page, once the router can make its links
  /** @type {any} */
  let shown = null;
  /** @type {any} */
  let shown_route = null;       //  what SHOWN is for; null for a page that only says what is wrong
  /** @type {any} */
  let shown_component = null;
  let asked = 0;

  /**
   * Show ROUTE; with KEEP, and its page shown already, give that page its
   * new data rather than draw it afresh. Gives what went wrong, or ''.
   * @param {any} route @param {boolean} [keep] @returns {Promise<string>}
   */
  async function show(route, keep = false) {
    const mine = ++asked;
    const page = o.pages.find((p) => p.routes.includes(route.Name) && (p.feature === undefined || app.site.Features.includes(p.feature)));
    const loaded = page ? await page.load(route) : { ok: false, problem: 'There is no such page here.' };
    if (mine !== asked) return '';   //  the visitor has moved on
    if (keep && shown_route !== null && Site_Routes.equal(route, shown_route)) {
      if (!loaded.ok) return NOT_REFRESHED;
      if (loaded.component === shown_component) {
        shown.set_props(loaded.props);
        header.set_props({ Me: app.me, Current: route.Name });
        return '';
      }
    }
    if (shown) shown.unmount();
    app.shown++;
    shown_route = loaded.ok ? route : null;
    shown_component = loaded.ok ? loaded.component : null;
    try {
      shown = loaded.ok
        ? mount(loaded.component, loaded.props, o.main)
        : mount(o.Problem_Page, { Problem: loaded.problem }, o.main);
    } catch (e) {
      // A page that cannot be drawn says so, rather than leaving nothing.
      reportError(e);
      shown_route = null;
      shown = mount(o.Problem_Page, { Problem: 'Something went wrong. Try again.' }, o.main);
    }
    if (header === null) header = mount(o.Header, { Me: app.me, Current: route.Name }, o.header);
    else header.set_props({ Me: app.me, Current: route.Name });
    const heading = o.main.querySelector('h1, h2');
    if (heading instanceof HTMLElement) {
      heading.setAttribute('tabindex', '-1');
      heading.focus({ preventScroll: true });   //  a screen reader hears the new page
    }
    return '';
  }

  app.refresh_me = async (keep = false) => {
    const me = await app.get('/api/account/me', Me);
    if (!me.ok && keep) return NOT_REFRESHED;
    app.me = me.ok ? me.value : Me.make({ Signed_In: false, Name: '', Display: '', Admin: false });
    if (keep) return app.reload();
    app.show_again();
    return '';
  };
  app.reload = () => show(app.router.current(), true);
  app.show_again = () => {
    show(app.router.current());
  };
  const me = await app.get('/api/account/me', Me);
  app.me = me.ok ? me.value : Me.make({ Signed_In: false, Name: '', Display: '', Admin: false });
  app.router = follow(Site_Routes, show, { hash: true });
}

export const Problem_Props = record('Problem_Props', { Problem: string_type('Shown_Problem', { max: 300 }) });
