// Firmamentum against a real DOM, under the strict policy the server sets
// (tools/browser_test.mjs). Results go back to the server as JSON.
import {
  Constraint_Error, record, Integer, string_type, list_type, Natural, Positive, h, component, mount, lock_builtins, builtins_locked,
  form, text_field, checkbox_field, fetcher, saved, routes, follow, scrolling_rows,
} from '/firmamentum/index.js';

const results = [];
const violations = [];
document.addEventListener('securitypolicyviolation', (e) => violations.push(`${e.violatedDirective}: ${e.blockedURI}`));

function check(name, f) {
  try {
    f();
    results.push({ name, ok: true });
  } catch (e) {
    results.push({ name, ok: false, message: String(e && e.stack || e) });
  }
}
function ok(c, m) {
  if (c !== true) throw new Error(m || 'not true');
}

const app = document.getElementById('app');
const errors = [];
const show = (c, props) => {
  const host = document.createElement('div');
  app.appendChild(host);
  return { host, m: mount(c, props, host, { on_error: (e) => errors.push(e) }) };
};

const Text = string_type('Text', { max: 200 });
const Nothing = record('Nothing', {});

// First, that the policy is in force: otherwise a clean run proves nothing.
check('the policy refuses HTML strings (Trusted Types)', () => {
  ok('trustedTypes' in window, 'this browser has no Trusted Types');
  let refused = false;
  try {
    document.createElement('div').innerHTML = '<b>x</b>';
  } catch (e) {
    refused = e instanceof TypeError;
  }
  ok(refused, 'innerHTML with a string was allowed');
});
check('the policy refuses eval', () => {
  let refused = false;
  try {
    (0, eval)('1');
  } catch (e) {
    refused = true;
  }
  ok(refused, 'eval ran');
});

// The probes' own reports arrive a little later; the checks below wait
// for them, then must add none.
await new Promise((r) => setTimeout(r, 300));
const from_probes = violations.length;

// Everything from here on, this page's own code and the example site's,
// runs with the built-ins locked, as a site that calls lock_builtins does.
let lock_error = null;
try {
  lock_builtins();
} catch (e) {
  lock_error = e;   //  reported below, rather than stopping the page
}
check('lock_builtins locks this browser\'s built-ins', () => {
  ok(lock_error === null, String(lock_error && lock_error.stack || lock_error));
  ok(builtins_locked());
  let refused = false;
  try {
    Array.prototype.map = () => [];
  } catch (e) {
    refused = e instanceof TypeError;
  }
  ok(refused, 'Array.prototype.map could still be replaced');
  const e = new Error('x');
  e.name = 'Mine';   //  ordinary code still names its own errors
  ok(e.name === 'Mine');
});

const Counter = component('Counter', {
  props: record('Counter_Props', { Start: Integer }),
  state: record('Counter_State', { Count: Integer }),
  init: (p) => Counter.state.make({ Count: p.Start }),
  messages: { Increment: null },
  update: (s) => Counter.state.with(s, { Count: s.Count + 1 }),
  view: (_p, s, send) => h('div', null, h('span', null, 'Count: ', s.Count), h('button', { on_click: () => send('Increment') }, '+')),
});

check('a counter counts', () => {
  const { host, m } = show(Counter, { Start: 1 });
  host.querySelector('button').click();
  host.querySelector('button').click();
  ok(host.querySelector('span').textContent === 'Count: 3', host.innerHTML);
  ok(m.state().Count === 3);
});

check('text stays text', () => {
  const Show = component('Show', {
    props: record('Show_Props', { Words: Text }), state: Nothing, init: () => Nothing.make({}), messages: {},
    update: (s) => s, view: (p) => h('p', null, p.Words),
  });
  const { host } = show(Show, { Words: '<img src=x onerror="document.title=1"><script>document.title=2</script>' });
  ok(host.querySelector('img') === null && host.querySelector('script') === null);
  ok(host.querySelector('p').textContent.startsWith('<img'));
});

check('a javascript: link is refused, and the page kept', () => {
  const Link = component('Link', {
    props: Nothing, state: record('Link_State', { To: Text }), init: () => Link.state.make({ To: '/a' }),
    messages: { Go: Text }, update: (s, _n, to) => Link.state.with(s, { To: to }),
    view: (_p, s, send) => h('nav', null, h('a', { href: s.To, target: '_blank' }, 'go'),
      h('button', { on_click: () => send('Go', 'java\tscript:alert(1)') }, 'x')),
  });
  const { host, m } = show(Link, {});
  const before = host.innerHTML;
  const errs = errors.length;
  host.querySelector('button').click();
  ok(errors.length === errs + 1 && errors[errs] instanceof Constraint_Error);
  ok(host.innerHTML === before && m.state().To === '/a');
  ok(host.querySelector('a').rel === 'noopener noreferrer');
});

check('a field shows the state, not what was typed', () => {
  const Form = component('Form', {
    props: Nothing, state: record('Form_State', { Name: Text }), init: () => Form.state.make({ Name: 'Ada' }),
    messages: { Typed: Text }, update: (s, _n, v) => Form.state.with(s, { Name: v.toUpperCase() }),
    view: (_p, s, send) => h('div', null, h('input', { value: s.Name, 'aria-label': 'Name', on_input: (e) => send('Typed', e.target.value) })),
  });
  const { host, m } = show(Form, {});
  const input = host.querySelector('input');
  ok(input.value === 'Ada');
  input.value = 'grace';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  ok(m.state().Name === 'GRACE' && input.value === 'GRACE', input.value);
});

check('keyed items keep their nodes when reordered', () => {
  const Item = record('Item', { Id: Natural });
  const Items = list_type('Items', Item, { max: 10 });
  const List = component('List', {
    props: Nothing, state: record('List_State', { Items }),
    init: () => List.state.make({ Items: Items.make([1, 2, 3].map((i) => Item.make({ Id: i }))) }),
    messages: { Reverse: null }, update: (s) => List.state.with(s, { Items: Items.make([...s.Items].reverse()) }),
    view: (_p, s, send) => h('ul', { on_click: () => send('Reverse') }, s.Items.map((i) => h('li', { key: i.Id }, String(i.Id)))),
  });
  const { host } = show(List, {});
  const [a, b, c] = host.querySelectorAll('li');
  host.querySelector('ul').click();
  const after = [...host.querySelectorAll('li')];
  ok(after[0] === c && after[1] === b && after[2] === a, host.innerHTML);
});

check('a button in a form does not submit it', () => {
  let submitted = false;
  const F = component('F', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s,
    view: () => h('form', { on_submit: (e) => { submitted = true; e.preventDefault(); } }, h('button', null, 'press')),
  });
  const { host } = show(F, {});
  host.querySelector('button').click();
  ok(submitted === false);
});

check('unmount empties the host', () => {
  const { host, m } = show(Counter, { Start: 0 });
  m.unmount();
  ok(host.childNodes.length === 0);
});

// ------------------------------------------------------- the newer parts

const Join = form('Join', {
  Name: text_field(string_type('Join_Name', { min: 1, max: 20 }), { label: 'Your name' }),
  Agree: checkbox_field({ label: 'I agree', required: true }),
});
const Join_State = record('Join_State', { Draft: Join.Draft, Sent: Natural });
const Join_Page = component('Join_Page', {
  props: Nothing, state: Join_State, init: () => Join_State.make({ Draft: Join.empty(), Sent: 0 }),
  messages: { Edit: Join.Edit, Invalid: null, Submit: Join.Value },
  update: (s, m, p) => (m === 'Edit' ? Join_State.with(s, { Draft: Join.edit(s.Draft, p) })
    : m === 'Invalid' ? Join_State.with(s, { Draft: Join.tried(s.Draft) }) : Join_State.with(s, { Sent: s.Sent + 1 })),
  view: (_p, s, send) => h('section', null, Join.view(s.Draft, { edit: (e) => send('Edit', e), invalid: () => send('Invalid'), submit: (v) => send('Submit', v) })),
});

check('a form sends nothing until every field passes, with real events', () => {
  const { host, m } = show(Join_Page, {});
  host.querySelector('button[type=submit]').click();
  ok(m.state().Sent === 0 && host.querySelectorAll('.field-error').length === 2, host.innerHTML);
  ok(location.pathname.endsWith('/index.html'), 'the browser did not send the form itself');
  const name = host.querySelector('#join-name');
  name.value = 'Ann';
  name.dispatchEvent(new Event('input', { bubbles: true }));
  host.querySelector('#join-agree').click();
  ok(host.querySelector('#join-agree').checked === true);
  host.querySelector('button[type=submit]').click();
  ok(m.state().Sent === 1, `sent ${m.state().Sent}`);
  ok(host.querySelectorAll('.field-error').length === 0);
  ok(host.querySelector('label[for=join-name]').control === name, 'the label names its field');
});

check('lengths go through the style, which the policy allows', () => {
  const Box = component('Sized', {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), messages: {}, update: (s) => s,
    view: () => h('div', { height_px: 37 }),
  });
  const { host } = show(Box, {});
  ok(host.firstChild.style.height === '37px', host.firstChild.style.height);
  ok(!host.firstChild.hasAttribute('style') || host.firstChild.getAttribute('style').includes('37px'));
});

check('a long list draws a window of its rows and follows the scroll', () => {
  const N = 50_000;
  const Rows = component('Rows', {
    props: Nothing, state: record('Rows_State', { Scroll: Natural }), init: () => Rows.state.make({ Scroll: 0 }),
    messages: { Scrolled: Natural }, update: (_s, _m, t) => Rows.state.make({ Scroll: t }),
    view: (_p, s, send) => scrolling_rows({
      count: N, row_height: 20, height: 100, scroll: s.Scroll, on_scroll: (t) => send('Scrolled', t),
      row: (i) => h('li', { key: i, class: 'row' }, `Row ${i}`), attributes: { class: 'rows' },
    }),
  });
  const { host, m } = show(Rows, {});
  const box = host.querySelector('ul');
  box.style.setProperty('height', '100px');
  box.style.setProperty('overflow', 'auto');
  box.style.setProperty('margin', '0');
  box.style.setProperty('padding', '0');
  for (const li of host.querySelectorAll('li')) li.style.setProperty('height', '20px');
  ok(host.querySelectorAll('li.row').length < 20, `${host.querySelectorAll('li.row').length} rows drawn`);
  box.scrollTop = 200_000;
  box.dispatchEvent(new Event('scroll'));
  ok(m.state().Scroll > 0, 'the scroll was sent');
  ok(host.querySelector('li.row').textContent !== 'Row 0', host.querySelector('li.row').textContent);
});

const Board_Notice = record('Board_Notice', { Id: Natural, Title: string_type('Board_Title', { max: 40 }) });
const Board_Notices = list_type('Board_Notices', Board_Notice, { max: 10 });
const api = fetcher({ allow: [`${location.origin}/tests/browser/`], timeout_ms: 5000 });
const fetched = await api.get('notices.json', Board_Notices);
const refused = await api.get('/firmamentum/index.js', Board_Notices);
const elsewhere = await api.get('https://example.org/', Board_Notices);
check('fetching: an allowed reply is a checked value, others are refused', () => {
  ok(fetched.ok === true && fetched.value[1].Title === 'Second', JSON.stringify(fetched));
  ok(refused.ok === false && refused.error.Kind === 'Refused', JSON.stringify(refused));
  ok(elsewhere.ok === false && elsewhere.error.Kind === 'Refused');
});

check('saved state round trips through localStorage', () => {
  const kept = saved('firmamentum-test.notices', Board_Notices);
  ok(kept.save(fetched.value).ok === true);
  const back = kept.load();
  ok(back.ok === true && Board_Notices.equal(back.value, fetched.value));
  localStorage.setItem('firmamentum-test.notices', '{"saved_by":"firmamentum","version":1,"value":[{"Id":-1,"Title":"x"}]}');
  ok(kept.load().why === 'Damaged');
  ok(kept.forget().ok === true && kept.load().why === 'Missing');
});

const Site = routes('Test_Site', { Home: '/', Post: { path: '/posts/:Id', params: { Id: Positive } } });
const seen_routes = [];
const router = follow(Site, (r) => seen_routes.push(Site.href(r)), { hash: true });
router.go(Site.route('Post', { Id: 7 }));
await new Promise((r) => setTimeout(r, 100));
location.hash = '#/posts/0';
await new Promise((r) => setTimeout(r, 100));
router.stop();
history.replaceState(null, '', location.pathname);
check('routes follow the address, and a bad one is Not_Found', () => {
  ok(seen_routes[0] === '/' && seen_routes[1] === '/posts/7' && seen_routes[2] === '/posts/0', JSON.stringify(seen_routes));
  ok(Site.match('/posts/0').Name === 'Not_Found');
});

check('a name that would shadow the document or a form is refused here too', () => {
  let refused = 0;
  for (const [tag, attrs] of [['img', { name: 'title', alt: 'x' }], ['img', { id: 'cookie', alt: 'x' }], ['form', { name: 'body' }], ['input', { name: 'action', 'aria-label': 'x' }]]) {
    try {
      h(tag, attrs);
    } catch (e) {
      if (e instanceof Constraint_Error) refused++;
    }
  }
  ok(refused === 4, `${refused} of 4 refused`);
  ok(h('h1', { id: 'title' }, 'x').tag === 'h1', 'a heading may be called title');
  ok(h('input', { name: 'title', 'aria-label': 'Title' }).tag === 'input', 'and a field');
  ok(document.createElement === Document.prototype.createElement);
});

check('nothing on the page can run code', () => {
  ok(app.querySelectorAll('script, iframe, object, embed, style').length === 0);
  for (const el of app.querySelectorAll('*')) {
    for (const a of el.attributes) ok(!a.name.startsWith('on'), `${el.tagName} has ${a.name}`);
  }
});

// The example site, driven as a reader would.
await import('./example_checks.js').then((m) => m.run(check, ok));

// Give any late policy report a moment, then send the results.
await new Promise((r) => setTimeout(r, 300));
check('the probes were reported, and nothing else', () => {
  ok(from_probes >= 1, 'the policy reported nothing for the probes: is it in force?');
  ok(violations.length === from_probes, violations.slice(from_probes).join('; '));
});
fetch('/result', { method: 'POST', body: JSON.stringify({ agent: navigator.userAgent, results, violations }) });
