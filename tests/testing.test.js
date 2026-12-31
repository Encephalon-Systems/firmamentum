import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { record, Natural, Time, component, h } from '../src/index.js';
import { render, select, Fake_Document } from '../src/testing.js';

const None = record('Testing_None', {});
const State = record('Testing_State', { Clicks: Natural, Ticks: Natural, Ticked: { type: Natural, default: 0 } });
const Page = component('Testing_Page', {
  props: None,
  state: State,
  init: () => State.make({ Clicks: 0, Ticks: 0 }),
  messages: { Click: null, Tick: Time, Tock: null, Ticked: Natural },
  every: { Tick: 1000, Tock: 250 },
  update(s, m, p) {
    if (m === 'Click') return State.with(s, { Clicks: s.Clicks + 1 });
    if (m === 'Ticked') return State.with(s, { Ticked: p });
    return State.with(s, { Ticks: s.Ticks + 1 });
  },
  view: (_p, s, send) => h('main', { class: 'page wide', id: 'top' },
    h('h1', null, 'Title  here'),
    h('form', null,
      h('label', { for: 'q' }, 'Search'),
      h('input', { id: 'q', name: 'q', type: 'search' }),
      h('label', null, 'Inside ', h('input', { type: 'checkbox', on_change: (e) => send('Ticked', e.target.checked ? 1 : 0) })),
      h('label', null, 'No field here'),
      h('select', { 'aria-label': 'Pick' }, h('option', { value: 'a' }, 'a')),
      h('button', { type: 'submit' }, 'Send'),
      h('button', { type: 'submit', disabled: true }, 'Off')),
    h('p', { 'data-x': 'say "hi"' }, `Clicks ${s.Clicks}, ticks ${s.Ticks}`),
    h('button', { on_click: () => send('Click') }, 'Count')),
});

test('a page found, read and used as a user would', () => {
  const page = render(Page, {}, { now: 5000 });
  A.equal(page.text_of(page.find('h1')), 'Title here', 'runs of spaces read as one');
  A.equal(page.find('main.page.wide#top').tagName, 'main');
  A.equal(page.find('input[type=search]').getAttribute('id'), 'q');
  A.equal(page.find('input[type="search"]').getAttribute('id'), 'q');
  A.equal(page.find('p[data-x]').tagName, 'p');
  A.equal(page.find('form label', 1).tagName, 'label');
  A.equal(page.find_all('form button').length, 2);
  A.equal(page.find_all('main button').length, 3);
  A.equal(page.find('nav'), undefined);
  A.throws(() => page.find('a > b'), /is not a selector this knows/);
  A.throws(() => page.find(''), /is not a selector/);
  A.equal(page.by_label('Search'), page.find('#q'));
  A.equal(page.by_label('Inside').getAttribute('type'), 'checkbox');
  A.equal(page.by_label('Pick').tagName, 'select');
  A.equal(page.by_label('No field here'), undefined);
  A.equal(page.by_label('Nothing'), undefined);
  A.equal(page.by_text('Count').tagName, 'button');
  A.equal(page.by_text('Send', 'form button').tagName, 'button');
  A.equal(page.by_text('Gone'), undefined);
  page.click(page.by_text('Count'));
  page.click(page.by_text('Count'));
  A.equal(page.text_of(page.find('p')), 'Clicks 2, ticks 0');
  A.match(page.html(), /data-x="say &quot;hi&quot;"/);
  A.equal(page.text_of(), 'Title hereSearchInside No field hereaSendOffClicks 2, ticks 0Count', 'as textContent joins it');
  // Clicking a submit button submits its form; a disabled one does not.
  let submitted = 0;
  page.find('form').addEventListener('submit', () => submitted++);
  page.click(page.by_text('Send'));
  page.click(page.by_text('Off'));
  A.equal(submitted, 1);
  page.submit(page.find('form'));
  A.equal(submitted, 2);
  A.throws(() => page.submit(page.find('h1')), /in no form/);
  page.type(page.by_label('Search'), 'cats');
  A.equal(page.by_label('Search').value, 'cats');
  page.choose(page.by_label('Pick'), 'a');
  page.tick(page.by_label('Inside'));
  A.equal(page.state().Ticked, 1);
  page.tick(page.by_label('Inside'));
  A.equal(page.state().Ticked, 0);
  page.tick(page.by_label('Inside'), true);
  A.equal(page.state().Ticked, 1);
  for (const f of [page.click, page.type, page.tick, page.choose, page.submit, page.scroll]) {
    A.throws(() => f(page.find('nav'), 'x'), /there is no such element on the page/);
  }
  A.throws(() => page.text_of(null), /no such element/);
  A.deepEqual(page.errors, []);
});

test('time is moved by hand, each timer run as it falls due', () => {
  const page = render(Page, {}, { now: 1000 });
  A.equal(page.now(), 1000);
  page.advance(999);
  A.equal(page.state().Ticks, 3, 'Tock at 250, 500 and 750');
  page.advance(1);
  A.equal(page.state().Ticks, 5, 'then Tick and Tock together at 1000');
  A.equal(page.now(), 2000);
  page.advance(0);
  A.equal(page.state().Ticks, 5);
  page.unmount();
  page.advance(5000);
  A.equal(page.state().Ticks, 5, 'stopped with the page');
  A.equal(render(Page, {}).now(), 0);
});

test('errors are kept, or go where they are told', () => {
  const Bad = component('Testing_Bad', {
    props: None, state: None, init: () => None.make({}), messages: { Break: null },
    update: () => { throw new Error('broken'); },
    view: (_p, _s, send) => h('button', { on_click: () => send('Break') }, 'Break'),
  });
  const page = render(Bad, {});
  page.click(page.find('button'));
  A.equal(page.errors.length, 1);
  /** @type {unknown[]} */
  const mine = [];
  const told = render(Bad, {}, { on_error: (e) => mine.push(e) });
  told.click(told.find('button'));
  A.equal(mine.length, 1);
  A.equal(told.errors.length, 0);
});

test('the document', () => {
  const doc = new Fake_Document();
  const root = doc.createElement('div');
  const a = doc.createElement('p');
  const t = doc.createTextNode('a<b>&c');
  root.appendChild(a);
  a.appendChild(t);
  A.equal(root.html, '<div><p>a&lt;b&gt;&amp;c</p></div>');
  A.equal(t.textContent, 'a<b>&c');
  A.equal(a.nextSibling, null);
  A.equal(doc.createTextNode('x').nextSibling, null);
  A.throws(() => root.insertBefore(doc.createElement('i'), t), /not a child/);
  A.throws(() => root.removeChild(t), /not a child/);
  A.throws(() => root.replaceChild(doc.createElement('i'), t), /not a child/);
  a.style.setProperty('height', '3px');
  A.equal(a.style.getPropertyValue('height'), '3px');
  A.match(root.html, /<p style="height: 3px">/);
  a.style.removeProperty('height');
  A.equal(a.style.getPropertyValue('height'), '');
  const f = () => {};
  a.addEventListener('click', f);
  a.removeEventListener('click', f);
  a.removeEventListener('keydown', f);
  A.equal(a.fire('click').defaultPrevented, false);
  A.deepEqual(select(root, 'p').map((e) => e.tagName), ['p']);
  A.equal(root.find('p'), a);
});
