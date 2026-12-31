import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Program_Error, record, component, h } from '../src/index.js';
import { render } from '../src/testing.js';

const None = record('A11y_None', {});

/** A component that shows VIEW; the error its first view gives, or null. @param {() => any} view */
function refusal(view) {
  const c = component('A11y_Page', { props: None, state: None, init: () => None.make({}), messages: {}, update: (s) => s, view });
  try {
    render(c, {});
    return null;
  } catch (e) {
    A.ok(e instanceof Program_Error, String(e));
    return /** @type {Error} */ (e).message;
  }
}

test('a picture needs alt text', () => {
  A.match(refusal(() => h('img', { src: 'a.png' })) ?? '', /A11y_Page: <img> needs alt text/);
  A.equal(refusal(() => h('img', { src: 'a.png', alt: '' })), null, 'empty for one that decorates');
  A.equal(refusal(() => h('img', { src: 'a.png', alt: 'A cat' })), null);
});

test('buttons and links need a name', () => {
  A.match(refusal(() => h('button')) ?? '', /<button> needs a name/);
  A.match(refusal(() => h('button', null, '  ')) ?? '', /<button> needs a name/);
  A.match(refusal(() => h('button', null, '\u00a0')) ?? '', /needs a name/);
  A.match(refusal(() => h('button', null, h('img', { src: 'x.png', alt: '' }))) ?? '', /needs a name/);
  A.match(refusal(() => h('button', { 'aria-label': ' ' })) ?? '', /needs a name/);
  A.match(refusal(() => h('button', { title: '' })) ?? '', /needs a name/);
  A.match(refusal(() => h('button', { 'aria-labelledby': '' })) ?? '', /needs a name/);
  A.equal(refusal(() => h('button', null, 'Save')), null);
  A.equal(refusal(() => h('button', null, 0)), null, 'a number is text');
  A.equal(refusal(() => h('button', null, h('span', null, h('b', null, 'Deep')))), null);
  A.equal(refusal(() => h('button', null, h('img', { src: 'x.png', alt: 'Close' }))), null);
  A.equal(refusal(() => h('button', { 'aria-label': 'Close' }, '×')), null);
  A.equal(refusal(() => h('button', { 'aria-labelledby': 'l' })), null);
  A.equal(refusal(() => h('button', { title: 'Close' })), null);
  A.match(refusal(() => h('a', { href: '/x' })) ?? '', /<a> needs a name/);
  A.equal(refusal(() => h('a', { href: '/x' }, 'Home')), null);
  A.equal(refusal(() => h('a', { id: 'top' })), null, 'an anchor with no href is no link');
});

test('a field needs a label', () => {
  A.match(refusal(() => h('form', null, h('input'))) ?? '', /<input> needs a label/);
  A.match(refusal(() => h('form', null, h('select'))) ?? '', /<select> needs a label/);
  A.match(refusal(() => h('form', null, h('textarea'))) ?? '', /<textarea> needs a label/);
  A.match(refusal(() => h('form', null, h('input', { id: 'n' }))) ?? '', /<input id=n> has no <label for=n> in the same view/);
  A.match(refusal(() => h('form', null, h('label', { for: 'm' }, 'M'), h('input', { id: 'n' }))) ?? '', /no <label for=n>/);
  A.equal(refusal(() => h('form', null, h('label', { for: 'n' }, 'Name'), h('input', { id: 'n' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { id: 'n' }), h('label', { for: 'n' }, 'Name'))), null, 'after it is as good');
  A.equal(refusal(() => h('label', null, 'Name ', h('span', null, h('input')))), null, 'inside a label');
  A.equal(refusal(() => h('form', null, h('input', { 'aria-label': 'Search' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { title: 'Search' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { type: 'hidden', name: 'x', value: '1' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { type: 'CHECKBOX', 'aria-label': 'On' }))), null);
  A.match(refusal(() => h('form', null, h('input', { type: 'Checkbox' }))) ?? '', /needs a label/);
  A.match(refusal(() => h('form', null, h('input', { type: 'submit' }))) ?? '', /<input type=submit> needs a value or aria-label/);
  A.match(refusal(() => h('form', null, h('input', { type: 'reset', value: ' ' }))) ?? '', /type=reset/);
  A.equal(refusal(() => h('form', null, h('input', { type: 'submit', value: 'Send' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { type: 'button', 'aria-label': 'Go' }))), null);
  A.match(refusal(() => h('form', null, h('input', { type: 'image', src: 'go.png' }))) ?? '', /<input type=image> needs alt text/);
  A.equal(refusal(() => h('form', null, h('input', { type: 'image', src: 'go.png', alt: 'Go' }))), null);
  A.equal(refusal(() => h('form', null, h('input', { type: 'image', src: 'go.png', title: 'Go' }))), null);
});

test('headings do not skip a level going down, and ids are not used twice', () => {
  A.match(refusal(() => h('main', null, h('h1', null, 'A'), h('h3', null, 'B'))) ?? '', /<h3> after <h1> skips a level/);
  A.match(refusal(() => h('main', null, h('h2', null, 'A'), h('div', null, h('h4', null, 'B')))) ?? '', /<h4> after <h2>/);
  A.equal(refusal(() => h('main', null, h('h3', null, 'A'), h('h4', null, 'B'), h('h2', null, 'C'), h('h3', null, 'D'))), null);
  A.equal(refusal(() => h('main', null, h('h6', null, 'Only'))), null, 'the first may be any level');
  A.equal(refusal(() => h('main', null, h('h1', null, 'A'), h('h1', null, 'B'), h('h2', null, 'C'))), null);
  A.match(refusal(() => h('main', null, h('p', { id: 'x' }), h('p', { id: 'x' }))) ?? '', /the id "x" is used twice/);
  A.equal(refusal(() => h('main', null, h('header', null, 'not a heading'), h('hr'))), null);
});

test('a refused view leaves the page as it was', () => {
  let broken = false;
  const Turn = component('A11y_Turn', {
    props: None, state: None, init: () => None.make({}), messages: { Break: null },
    update: (s) => {
      broken = true;
      return s;
    },
    view: (_p, _s, send) => (broken ? h('div', null, h('img', { src: 'x.png' })) : h('div', null, h('button', { on_click: () => send('Break') }, 'Break it'))),
  });
  const page = render(Turn, {});
  const before = page.html();
  page.click(page.find('button'));
  A.equal(page.errors.length, 1);
  A.match(String(page.errors[0]), /needs alt text/);
  A.equal(page.html(), before);
});

test('a component inside a button names it: its own view is checked', () => {
  const Label = component('A11y_Label', { props: None, state: None, init: () => None.make({}), messages: {}, update: (s) => s, view: () => h('span', null, 'Inner') });
  A.equal(refusal(() => h('button', null, h(Label, {}))), null);
});

test('an id or name that would shadow the page\'s own is refused', async () => {
  const { h: make } = await import('../src/index.js');
  for (const bad of ['appendChild', 'addEventListener', '__proto__', 'constructor']) {
    A.throws(() => make('img', { name: bad, alt: 'x' }), /is a name the page itself uses/, bad);
    A.throws(() => make('img', { id: bad, alt: 'x' }), /is a name the page itself uses/, bad);
    A.throws(() => make('form', { name: bad }), /is a name the page itself uses/, bad);
    A.throws(() => make('input', { name: bad, 'aria-label': 'x' }), /is a name the page itself uses/, bad);
    A.throws(() => make('button', { id: bad }, 'x'), /is a name the page itself uses/, bad);
  }
  A.throws(() => make('img', { name: 'cookie', alt: 'x' }), /page itself uses/, 'the document\'s own');
  A.throws(() => make('form', { name: 'createElement' }), /page itself uses/);
  A.throws(() => make('input', { name: 'submit', 'aria-label': 'x' }), /page itself uses/, 'the form\'s own');
  A.throws(() => make('select', { id: 'elements', 'aria-label': 'x' }), /page itself uses/);
  A.equal(make('textarea', { name: 'body', 'aria-label': 'x' }).tag, 'textarea', 'a form has no body to shadow');
  A.equal(make('input', { name: 'cookie', 'aria-label': 'x' }).tag, 'input', 'nor a cookie');
  A.equal(make('p', { id: 'createElement' }).tag, 'p', 'a paragraph shadows nothing');
  A.equal(make('form', { id: 'submit' }).tag, 'form', 'nor does a form by its id');
  for (const fine of ['name', 'email', 'top', 'q', 'join-name']) A.equal(make('input', { name: fine, 'aria-label': 'x' }).tag, 'input');
});

test('in a browser, what its document and forms have is refused as well', async () => {
  const { Fake_Document } = await import('../src/testing.js');
  const { clobbers, page_objects } = await import('../src/ui.js');
  const objects = page_objects(new Fake_Document());
  A.equal(objects.length, 1);
  A.equal(clobbers('img', 'name', 'changes', objects), true, 'a property the document has');
  A.equal(clobbers('img', 'id', 'changes', objects), true);
  A.equal(clobbers('input', 'name', 'changes', objects), false, 'a field shadows only its form');
  A.equal(clobbers('input', 'name', 'title', objects), false, 'an ordinary field name, though a form has it');
  A.equal(clobbers('input', 'name', 'elements', objects), true, 'but not one code calls');
  A.equal(clobbers('form', 'name', 'changes', objects), true, 'a named form shadows the document');
  A.equal(clobbers('form', 'id', 'changes', objects), false);
  A.equal(clobbers('img', 'name', 'q', objects), false);
  A.equal(clobbers('img', 'name', 'q'), false, 'outside a browser, only the list');
  A.deepEqual(page_objects(undefined), []);
});
