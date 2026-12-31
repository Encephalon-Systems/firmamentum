// Firmamentum against a real DOM, under the strict policy the server sets
// (tools/browser_test.mjs). Results go back to the server as JSON.
import {
  Constraint_Error, record, Integer, string_type, list_type, Natural, h, component, mount, lock_builtins, builtins_locked,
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
lock_builtins();
check('lock_builtins locks this browser\'s built-ins', () => {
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
    view: (_p, s, send) => h('div', null, h('input', { value: s.Name, on_input: (e) => send('Typed', e.target.value) })),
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
