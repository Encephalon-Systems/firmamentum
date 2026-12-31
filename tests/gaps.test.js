// The last corners of the new modules: each line here is a path that
// nothing else takes.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Program_Error, record, list_type, string_type, subtype, Natural, fetcher, to_json, saved, visible_rows,
  form, number_field, component, h,
} from '../src/index.js';
import { render, Fake_Document } from '../src/testing.js';

const Notices = list_type('Gap_Notices', Natural, { max: 3 });
const API = 'https://api.example.org/';

test('a fetcher on a page reads relative addresses against it', () => {
  const had = Object.getOwnPropertyDescriptor(globalThis, 'location');
  try {
    Object.defineProperty(globalThis, 'location', { configurable: true, value: { href: 'https://api.example.org/page' } });
    const api = fetcher({ allow: [API], fetch: async () => new Response('[]') });
    A.ok(api.allows('notices'));
  } finally {
    if (had) Object.defineProperty(globalThis, 'location', had);
    else delete globalThis.location;
  }
});

test('a Content-Type that is not text, and a reader that will not stop', async () => {
  const odd_type = fetcher({ allow: [API], fetch: async () => ({ status: 200, headers: { get: () => 5 } }) });
  A.equal((await odd_type.get(`${API}x`, Notices)).error.Kind, 'Not_Json');
  const no_headers = fetcher({ allow: [API], fetch: async () => ({ status: 200 }) });
  A.equal((await no_headers.get(`${API}x`, Notices)).error.Kind, 'Not_Json');
  const stubborn = fetcher({
    allow: [API], max_bytes: 2,
    fetch: async () => ({
      status: 200,
      headers: new Headers({ 'Content-Type': 'application/json' }),
      body: { getReader: () => ({ read: async () => ({ done: false, value: new Uint8Array(5) }), cancel: async () => { throw new Error('no'); } }) },
    }),
  });
  A.equal((await stubborn.get(`${API}x`, Notices)).error.Kind, 'Too_Large');
});

test('options may be objects with no prototype', () => {
  const o = Object.assign(Object.create(null), { count: 1, row_height: 1, height: 1, scroll: 0 });
  A.equal(visible_rows(o).last, 1);
});

test('to_json takes only a type', () => {
  A.throws(() => to_json({ kind: 'record' }, {}), /to_json takes a type Firmamentum made/);
});

test('an optional field shows itself', () => {
  const F = form('Gap_Form', { N: number_field(Natural, { label: 'N', optional: true }) });
  const T = F.Value.field_type('N');
  A.equal(T.image(null), 'null');
  A.equal(T.image(3), '3');
  A.ok(!T.equal(null, 3) && T.equal(null, null) && T.equal(3, 3));
  A.equal(F.Value.image(F.Value.make({ N: null })), '(N => null)');
});

test('a value that does not read back as itself is never saved', () => {
  // A predicate that says yes once and no after: its values cannot be trusted to load.
  let asked = 0;
  const Fickle = subtype('Fickle', Natural, () => ++asked <= 1, 'is asked once');
  const kept = saved('fickle', Fickle, { storage: { setItem() { A.fail('written'); }, getItem: () => null, removeItem() {} } });
  A.throws(() => kept.save(1), /does not read back as itself/);
  A.ok(Program_Error);
});

test('the document: a text node\'s data, an event prevented, labels round other fields', () => {
  const doc = new Fake_Document();
  const t = doc.createTextNode('x');
  A.equal(t.data, 'x');
  t.data = 'y';
  A.equal(doc.changes, 1);
  const e = doc.createElement('p').fire('click');
  e.preventDefault();
  A.equal(e.defaultPrevented, true);
  const None = record('Gap_None', {});
  const Page = component('Gap_Page', {
    props: None, state: None, init: () => None.make({}), messages: {}, update: (s) => s,
    view: () => h('form', null,
      h('label', null, 'Pick ', h('select', null, h('option', { value: 'a' }, 'a'))),
      h('label', null, 'Say ', h('textarea')),
      h('div', { class: 'wrap' }, h('em', null, 'Wrapped'))),
  });
  const page = render(Page, {});
  A.equal(page.by_label('Pick').tagName, 'select');
  A.equal(page.by_label('Say').tagName, 'textarea');
  A.equal(page.by_text('Wrapped').tagName, 'em', 'the innermost element with the text');
  A.ok(string_type);
});
