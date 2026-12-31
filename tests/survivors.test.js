// Faults the planting tool once found unguarded, each now caught here.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Program_Error, Constraint_Error, record, list_type, Natural, Positive, Float, fetcher, routes, saved, from_json,
  form, number_field, date_field, checkbox_field, time_of, component, h,
} from '../src/index.js';
import { is_plain } from '../src/primordials.js';
import { render } from '../src/testing.js';

const Ns = list_type('Surv_Ns', Natural, { max: 3 });
const API = 'https://api.example.org/v1/';
const None = record('Surv_None', {});
const page_of = (view) => component(`Surv_${++made}`, { props: None, state: None, init: () => None.make({}), messages: {}, update: (s) => s, view });
let made = 0;
/** The reason a view is refused, or null. */
const drawn = (view) => {
  try {
    render(page_of(view), {});
    return null;
  } catch (e) {
    return e.message;
  }
};

test('fetching: a reason of exactly 500 characters is kept whole; a reply of exactly the limit is read', async () => {
  const say = 'x'.repeat(490);   //  "no reply: " and these make 500
  const r = await fetcher({ allow: [API], fetch: async () => { throw new Error(say); } }).get(`${API}x`, Ns);
  A.equal(r.error.Detail.length, 500);
  A.ok(!r.error.Detail.endsWith('...'));
  const body = '[1,2]';
  const exact = await fetcher({
    allow: [API], max_bytes: body.length,
    fetch: async () => new Response(body, { headers: { 'Content-Type': 'application/json', 'Content-Length': String(body.length) } }),
  }).get(`${API}x`, Ns);
  A.equal(exact.ok, true);
});

test('fetching: only %2e, %2f and %5c are steps, wherever the letters fall', () => {
  const api = fetcher({ allow: [API], fetch: async () => new Response('[]') });
  A.ok(api.allows(`${API}x2e`), 'no % before them');
  A.ok(api.allows(`${API}x2fy`));
  A.ok(api.allows(`${API}5c`));
});

test('forms: an optional field\'s type, and text with every kind of space around it', () => {
  const F = form('Surv_Form', {
    N: number_field(Natural, { label: 'N', optional: true }),
    F: number_field(Float, { label: 'F' }),
    D: date_field({ label: 'D', optional: true }),
    T: checkbox_field({ label: 'T' }),
  });
  const N = F.Value.field_type('N');
  A.ok(N.valid(null) && N.valid(3) && !N.valid('x') && !N.valid(-1));
  const D = F.Value.field_type('D');
  A.equal(D.equal(null, time_of(0)), false);
  A.equal(D.equal(time_of(0), null), false);
  A.equal(D.equal(time_of(5), time_of(5)), true);
  const typed = (f, t) => F.edit(F.empty(), F.Edit.make({ Field: f, Text: t }));
  let d = typed('N', ' \t\n\r\f12\f\r\n\t ');
  d = F.edit(d, F.Edit.make({ Field: 'F', Text: '0.' + '0'.repeat(97) + '1' }));
  const read = F.read(d);
  A.equal(read.ok, true, JSON.stringify(read));
  A.equal(read.value.N, 12);
  A.equal(F.Edit.make({ Field: 'N', Text: '' }).Ticked, false, 'an edit ticks nothing unless it says so');
  const long = F.read(F.edit(F.empty(), F.Edit.make({ Field: 'F', Text: '1'.repeat(101) })));
  A.match(long.errors?.F ?? JSON.stringify(long), /more than 100 characters/);
});

test('forms: a form not busy is a plain form, named in lower case', () => {
  const Zed = form('Zed_Form', { Ok: checkbox_field({ label: 'Ok' }) });
  const page = render(page_of(() => Zed.view(Zed.empty(), { edit() {}, invalid() {}, submit() {} })), {});
  const f = page.find('form');
  A.equal(f.hasAttribute('novalidate'), true);
  A.equal(f.hasAttribute('aria-busy'), false);
  A.equal(page.find('button').hasAttribute('disabled'), false);
  A.equal(page.by_label('Ok').getAttribute('id'), 'zed-form-ok');
});

test('json and routes: what is not a route, and a bad name for a set of them', () => {
  const S = routes('Surv_Site', { Home: '/' });
  A.throws(() => from_json(S.Route, 5), /is not an object/);
  A.throws(() => from_json(S.Route, { Name: 'Home', Params: {}, X: 1 }), /no field X/);
  A.throws(() => routes(5, { Home: '/' }), /: routes: the name must be an Ada identifier$/);
  A.throws(() => routes('two words', { Home: '/' }), /: routes: the name must be an Ada identifier$/);
  const home = S.route('Home');
  A.equal(S.Route.valid(Object.freeze({ Name: 'Home', Params: home.Params, X: 1 })), false, 'a third part');
  A.equal(S.Route.valid(Object.freeze({ Name: 'Home', X: 1 })), false, 'no Params');
  A.throws(() => S.Route.check(Object.freeze({ Name: 'Home', X: 1 })), /is not a route made by Surv_Site/, 'said as such');
  A.throws(() => S.Route.check(Object.freeze({ Name: 'Home', Params: home.Params, X: 1 })), /is not a route made by Surv_Site/);
  A.equal(S.Route.valid(Object.freeze({ X: 1, Params: home.Params })), false, 'no Name');
});

test('is_plain', () => {
  A.equal(is_plain(null), false);
  A.equal(is_plain(5), false);
  A.equal(is_plain([]), false);
  A.equal(is_plain(Object.create(null)), true);
});

test('saved: text that is no object at all is Damaged', () => {
  const m = new Map();
  const kept = saved('surv', Ns, { storage: { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) } });
  for (const text of ['5', 'null', '"abc"', 'true']) {
    m.set('surv', text);
    A.equal(kept.load().why, 'Damaged', text);
  }
});

test('ui: the longest length, a name of spaces, h6, and output is no label', () => {
  A.equal(drawn(() => h('div', { height_px: 10_000_000 })), null);
  for (const space of ['\t', '\n', '\f', '\r', '\u00a0', ' ']) {
    A.match(String(drawn(() => h('button', null, `${space}${space}`))), /needs a name/, JSON.stringify(space));
  }
  A.match(String(drawn(() => h('main', null, h('h1', null, 'a'), h('h6', null, 'b')))), /skip/);
  A.equal(drawn(() => h('main', null, h('h1', null, 'a'), h('hr'), h('h2', null, 'b'))), null);
  A.match(String(drawn(() => h('form', null, h('output', { for: 'q' }, 'x'), h('input', { id: 'q' })))), /label/);
});

test('ui: a component inside an element is stopped when the element goes', () => {
  let ticks = 0;
  const Ticker = component('Surv_Ticker', {
    props: None, state: None, init: () => None.make({}), messages: { Tick: null }, every: { Tick: 100 },
    update: (s) => { ticks++; return s; }, view: () => h('span', null, 'tick'),
  });
  const Show = record('Surv_Show', { On: Natural });
  const Parent = component('Surv_Parent', {
    props: None, state: Show, init: () => Show.make({ On: 1 }), messages: { Hide: null },
    update: () => Show.make({ On: 0 }),
    view: (_p, s, send) => h('main', null,
      s.On === 1 ? h('div', null, h('section', null, h(Ticker, {}))) : h('p', null, 'gone'),
      h('button', { on_click: () => send('Hide') }, 'Hide')),
  });
  const page = render(Parent, {});
  page.advance(250);
  A.equal(ticks, 2);
  page.click(page.by_text('Hide'));
  page.advance(1000);
  A.equal(ticks, 2, 'its timer stopped with it');
  A.deepEqual(page.errors, []);
});

test('fetching: spaces and tabs around a Content-Type, as a raw header gives them', async () => {
  const kind = async (t) => (await fetcher({ allow: [API], fetch: async () => ({ status: 200, headers: { get: () => t }, body: new Response('[1]').body }) }).get(`${API}x`, Ns)).ok;
  A.equal(await kind(' \tapplication/json'), true);
  A.equal(await kind('\t application/json'), true);
  A.equal(await kind('application/json \t'), true);
  A.equal(await kind('application/json\t ;q=1'), true);
  A.equal(await kind('  '), false);
  A.equal(await kind('application/jsonx '), false);
});

test('testing: an option starts unselected', async () => {
  const { Fake_Document } = await import('../src/testing.js');
  A.equal(new Fake_Document().createElement('option').selected, false);
});
