import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, record, range, real, modular, enumeration, string_type, Natural, Positive,
  routes, follow, component, h,
} from '../src/index.js';
import { render } from '../src/testing.js';

const Kind = enumeration('Shelf_Kind', ['News', 'Notes']);
const Site = routes('Site', {
  Home: '/',
  About: '/about',
  Post: { path: '/posts/:Id', params: { Id: Positive } },
  Shelf: { path: '/shelf/:K/:Page', params: { K: Kind, Page: Natural } },
  Tag: { path: '/tags/:Word', params: { Word: string_type('Tag_Word', { min: 1, max: 20 }) } },
  Scale: { path: '/scale/:Z/:B', params: { Z: real('Zoom', 0.5, 4), B: modular('Byte_Of', 256) } },
});

/** @param {string} p */
const seen = (p) => Site.Route.image(Site.match(p));

test('an address names one route, its parameters checked', () => {
  A.equal(seen('/'), 'Home ()');
  A.equal(seen('/about'), 'About ()');
  A.equal(seen('/about/'), 'About ()', 'a final / is no segment');
  A.equal(seen('/about?x=1#top'), 'About ()');
  A.equal(seen('/posts/12'), 'Post (Id => 12)');
  A.equal(seen('/posts/-1'), 'Not_Found (Path => /posts/-1)');
  A.equal(seen('/posts/0'), 'Not_Found (Path => /posts/0)', 'Positive starts at 1');
  A.equal(seen('/posts/012'), 'Not_Found (Path => /posts/012)', 'one way to write a number');
  A.equal(seen('/posts/1e3'), 'Not_Found (Path => /posts/1e3)');
  A.equal(seen('/posts/9007199254740993'), 'Not_Found (Path => /posts/9007199254740993)');
  A.equal(seen('/shelf/News/0'), 'Shelf (K => News, Page => 0)');
  A.equal(seen('/shelf/news/0'), 'Not_Found (Path => /shelf/news/0)');
  A.equal(seen('/tags/caf%C3%A9'), 'Tag (Word => café)', 'decoded');
  A.equal(seen('/tags/%E0'), 'Not_Found (Path => /tags/%E0)', 'a broken escape');
  A.equal(seen(`/tags/${'x'.repeat(21)}`), `Not_Found (Path => /tags/${'x'.repeat(21)})`);
  A.equal(seen('/scale/1.5/255'), 'Scale (Z => 1.5, B => 255)');
  A.equal(seen('/scale/-0/2'), 'Not_Found (Path => /scale/-0/2)');
  A.equal(seen('/scale/1.5/256'), 'Not_Found (Path => /scale/1.5/256)');
  A.equal(seen('/scale/1./2'), 'Not_Found (Path => /scale/1./2)');
  A.equal(seen('/a//b'), 'Not_Found (Path => /a//b)');
  A.equal(seen('//about'), 'Not_Found (Path => //about)');
  A.equal(seen('about'), 'Not_Found (Path => about)');
  A.equal(seen(''), 'Not_Found (Path => )');
  A.equal(Site.match(`/${'x'.repeat(5000)}`).Params.Path.length, 2048, 'a long path is cut to fit');
  A.throws(() => Site.match(7), Constraint_Error);
});

test('a route makes its own address', () => {
  A.equal(Site.href('Home'), '/');
  A.equal(Site.href('Post', { Id: 5 }), '/posts/5');
  A.equal(Site.href(Site.route('Tag', { Word: 'a b/c' })), '/tags/a%20b%2Fc');
  A.equal(seen(Site.href('Tag', { Word: 'a b/c' })), 'Tag (Word => a b/c)', 'and reads back');
  A.equal(Site.href(Site.match('/nowhere')), '/nowhere');
  A.equal(Site.href(Site.match('//evil.example/x')), '/', 'never a link to another site');
  A.equal(Site.href(Site.match('/\\evil.example/x')), '/');
  A.equal(Site.href(Site.match('evil')), '/');
  A.throws(() => Site.href('Post', { Id: 0 }), Constraint_Error);
  A.throws(() => Site.href('Post', {}), /Id is missing/);
  A.throws(() => Site.href('Nope'), Constraint_Error);
  A.throws(() => Site.href({ Name: 'Home', Params: {} }), /not a route made by Site/);
});

test('routes are values: checked, compared, kept in records', () => {
  const R = Site.Route;
  A.ok(R.valid(Site.route('Home')));
  A.ok(!R.valid({ Name: 'Home', Params: Site.route('Home').Params }), 'not frozen');
  A.ok(!R.valid(Object.freeze({ Name: 'Home' })));
  A.ok(!R.valid(Object.freeze({ Name: 'Home', Params: {}, x: 1 })));
  A.ok(!R.valid(Object.freeze({ Name: 'Home', x: 1 })));
  A.ok(!R.valid(Object.freeze({ Name: 'Gone', Params: {} })));
  A.ok(!R.valid(Object.freeze({ Name: 'Post', Params: Site.route('Home').Params })));
  A.ok(!R.valid(null));
  A.throws(() => R.check(7), /Site_Route: 7 is not a route made by Site/);
  A.throws(() => R.check(Object.freeze({ Name: 'Gone', Params: {} })), /"Gone" is not one of its routes/);
  A.throws(() => R.check(Object.freeze({ Name: 'Post', Params: Site.route('Home').Params })), /Post: its parameters are not right/);
  A.ok(Site.equal(Site.match('/posts/3'), Site.route('Post', { Id: 3 })));
  A.ok(!Site.equal(Site.match('/posts/3'), Site.route('Post', { Id: 4 })));
  A.ok(!Site.equal(Site.match('/posts/3'), Site.route('About')));
  const Held = record('Held', { At: Site.Route });
  A.ok(Held.equal(Held.make({ At: Site.match('/about') }), Held.make({ At: Site.route('About') })));
  A.deepEqual(Site.Name.literals, ['Home', 'About', 'Post', 'Shelf', 'Tag', 'Scale', 'Not_Found']);
});

test('a set of routes refuses what is not right', () => {
  A.throws(() => routes('bad name', { A: '/' }), /an Ada identifier/);
  A.throws(() => routes(3, { A: '/' }), /an Ada identifier/);
  A.throws(() => routes('S', []), /must be a plain object/);
  A.throws(() => routes('S', {}), /no routes/);
  A.throws(() => routes('S', { 'a-b': '/' }), /is not a route name/);
  A.throws(() => routes('S', { [Symbol('x')]: '/' }), /is not a route name/);
  A.throws(() => routes('S', { Not_Found: '/' }), /Not_Found is the route of every other/);
  A.throws(() => routes('S', { A: 3 }), /a route is a path or/);
  A.throws(() => routes('S', { A: { path: '/', more: 1 } }), /no part more/);
  A.throws(() => routes('S', { A: 'about' }), /must begin with \//);
  A.throws(() => routes('S', { A: { path: 3 } }), /must begin with \//);
  A.throws(() => routes('S', { A: { path: '/:Id', params: [] } }), /params must be a plain object/);
  A.throws(() => routes('S', { A: '/:Id' }), /no type for the parameter Id/);
  A.throws(() => routes('S', { A: { path: '/:Id/:Id', params: { Id: Natural } } }), /used twice/);
  A.throws(() => routes('S', { A: { path: '/x', params: { Id: Natural } } }), /Id is not in the path/);
  A.throws(() => routes('S', { A: { path: '/:Id', params: { Id: record('Box', {}) } } }), /a parameter is a range/);
  A.throws(() => routes('S', { A: { path: '/:Id', params: { Id: null } } }), /a parameter is a range/);
  A.throws(() => routes('S', { A: { path: '/:Id', params: { Id: Natural, [Symbol('s')]: Natural } } }), /is not in the path/);
  A.throws(() => routes('S', { A: '/a b' }), /not a plain path segment/);
  A.throws(() => routes('S', { A: '/a%20b' }), /not a plain path segment/);
  A.throws(() => routes('S', { A: '/a', B: '/a/' }), /another route has the same path/);
  A.throws(() => routes('S', { A: { path: '/p/:X', params: { X: Natural } }, B: { path: '/p/:Y', params: { Y: Kind } } }), /same path/);
});

// ------------------------------------------------------------- following

/** A window with an address and a history, events fired by hand. */
function fake_window(path = '/', hash = '') {
  /** @type {Map<string, Set<Function>>} */
  const listeners = new Map();
  const win = {
    location: { pathname: path, hash },
    history: {
      /** @type {string[]} */
      pushed: [],
      /** @param {any} _s @param {string} _t @param {string} url */
      pushState(_s, _t, url) {
        this.pushed.push(url);
        win.location.pathname = url;
      },
    },
    /** @param {string} t @param {Function} f */
    addEventListener(t, f) {
      if (!listeners.has(t)) listeners.set(t, new Set());
      listeners.get(t)?.add(f);
    },
    /** @param {string} t @param {Function} f */
    removeEventListener(t, f) {
      listeners.get(t)?.delete(f);
    },
    /** @param {string} t */
    fire(t) {
      for (const f of [...(listeners.get(t) ?? [])]) f();
    },
    listeners,
  };
  return win;
}

test('follow keeps a route in step with the address', () => {
  const win = fake_window('/posts/7');
  /** @type {any[]} */
  const got = [];
  const r = follow(Site, (route) => got.push(Site.href(route)), { window: win });
  A.deepEqual(got, ['/posts/7'], 'told at once');
  r.go(Site.route('About'));
  A.deepEqual(win.history.pushed, ['/about']);
  A.deepEqual(got, ['/posts/7', '/about']);
  A.equal(Site.href(r.current()), '/about');
  win.location.pathname = '/';   //  the back button
  win.fire('popstate');
  A.deepEqual(got, ['/posts/7', '/about', '/']);
  A.throws(() => r.go({}), Constraint_Error);
  r.stop();
  r.stop();
  A.equal(win.listeners.get('popstate')?.size, 0);
  win.fire('popstate');
  A.equal(got.length, 3);
  A.throws(() => r.go(Site.route('Home')), /stopped/);
});

test('follow by the hash, for a site of files', () => {
  const win = fake_window('/index.html', '#/posts/3');
  /** @type {string[]} */
  const got = [];
  const r = follow(Site, (route) => got.push(Site.href(route)), { window: win, hash: true });
  A.deepEqual(got, ['/posts/3']);
  r.go(Site.route('About'));
  A.equal(win.location.hash, '/about');
  win.location.hash = '#/about';
  win.fire('hashchange');
  A.deepEqual(got, ['/posts/3', '/about']);
  win.location.hash = '';
  win.fire('hashchange');
  A.equal(got[2], '/', 'no hash is home');
  win.location.hash = '#top';
  win.fire('hashchange');
  A.equal(got[3], '/', 'a plain anchor is home too');
  A.equal(r.current().Name, 'Home', 'and is Home, not a path called "top"');
  const link = r.link(Site.route('About'), null, 'About');
  A.equal(link.attrs.href, '#/about');
});

test('links go without loading the page, unless the user asks for that', () => {
  const win = fake_window('/');
  const State = record('Nav_State', { At: Site.Route });
  /** @type {any} */
  let router;
  const Nav = component('Nav', {
    props: record('Nav_Props', {}),
    state: State,
    init: () => State.make({ At: Site.route('Home') }),
    messages: { Go: Site.Route },
    update: (s, _m, r) => State.make({ At: r }),
    view: (_p, s) => h('nav', null,
      router.link(Site.route('Home'), { class: 'home' }, 'Home'),
      router.link(Site.route('About'), null, 'About'),
      router.link(Site.route('Post', { Id: 1 }), { target: '_blank' }, 'Post'),
      h('p', null, s.At.Name)),
  });
  /** @type {any} */
  let page;
  router = follow(Site, (r) => page?.send('Go', r), { window: win });
  page = render(Nav, {});
  const home = page.by_text('Home', 'a');
  A.equal(home.getAttribute('aria-current'), 'page');
  A.equal(home.getAttribute('class'), 'home');
  const about = page.by_text('About', 'a');
  A.equal(about.getAttribute('href'), '/about');
  const plain = about.fire('click');
  A.equal(plain.defaultPrevented, true);
  A.equal(page.text_of(page.find('p')), 'About');
  A.equal(page.by_text('About', 'a').getAttribute('aria-current'), 'page');
  A.equal(page.by_text('Home', 'a').hasAttribute('aria-current'), false);
  for (const extra of [{ ctrlKey: true }, { metaKey: true }, { shiftKey: true }, { altKey: true }, { button: 1 }, { defaultPrevented: true }]) {
    const e = page.by_text('Home', 'a').fire('click', extra);
    A.equal(page.text_of(page.find('p')), 'About', JSON.stringify(extra));
    if (!extra.defaultPrevented) A.equal(e.defaultPrevented, false);
  }
  const blank = page.by_text('Post', 'a').fire('click');
  A.equal(blank.defaultPrevented, false, 'a new tab is the browser\'s');
  A.equal(win.history.pushed.length, 1);
  A.throws(() => router.link({}, null), Constraint_Error);
  A.throws(() => router.link(Site.route('Home'), []), /must be a plain object/);
  A.throws(() => router.link(Site.route('Home'), { href: '/x' }), /makes its own href/);
  A.throws(() => router.link(Site.route('Home'), { on_click() {} }), /makes its own href and on_click/);
  A.equal(router.link(Site.route('Home'), { download: 'x' }, 'D').attrs.download, 'x');
  const dl = router.link(Site.route('About'), { download: 'x' }, 'D');
  A.ok(dl.events.click);
  A.deepEqual(page.errors, []);
});

test('follow refuses what is not right', () => {
  const win = fake_window();
  A.throws(() => follow({ kind: 'routes' }, () => {}, { window: win }), /takes the routes routes\(\) made/);
  A.throws(() => follow(null, () => {}, { window: win }), /takes the routes/);
  A.throws(() => follow(Site, 1, { window: win }), /on_route must be a function/);
  A.throws(() => follow(Site, () => {}, []), /must be a plain object/);
  A.throws(() => follow(Site, () => {}, { window: win, mode: 'hash' }), /no option mode/);
  A.throws(() => follow(Site, () => {}, { window: win, hash: 'yes' }), /hash must be true or false/);
  A.throws(() => follow(Site, () => {}, { window: {} }), /needs a window/);
  A.throws(() => follow(Site, () => {}), /needs a window/, 'Node has none');
  A.throws(() => follow(Site, () => {}, { window: { location: {}, history: {} } }), /needs a window/);
  A.ok(Program_Error && range);
});
