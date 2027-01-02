import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Program_Error, Constraint_Error, record, list_type, Natural, string_type, component, h, visible_rows, scrolling_rows } from '../src/index.js';
import { render } from '../src/testing.js';

test('which rows are in view', () => {
  const at = (/** @type {number} */ scroll, extra = 0) => ({ ...visible_rows({ count: 100, row_height: 10, height: 50, scroll, extra }) });
  A.deepEqual(at(0), { first: 0, last: 6, before: 0, after: 940 });
  A.deepEqual(at(5), { first: 0, last: 6, before: 0, after: 940 });
  A.deepEqual(at(10), { first: 1, last: 7, before: 10, after: 930 });
  A.deepEqual(at(500), { first: 50, last: 56, before: 500, after: 440 });
  A.deepEqual(at(950), { first: 95, last: 100, before: 950, after: 0 });
  A.deepEqual(at(5000), { first: 95, last: 100, before: 950, after: 0 }, 'past the end reads as the end');
  A.deepEqual(at(500, 4), { first: 46, last: 60, before: 460, after: 400 });
  A.deepEqual(at(0, 4), { first: 0, last: 10, before: 0, after: 900 });
  A.deepEqual({ ...visible_rows({ count: 0, row_height: 10, height: 50, scroll: 0 }) }, { first: 0, last: 0, before: 0, after: 0 });
  A.deepEqual({ ...visible_rows({ count: 3, row_height: 10, height: 50, scroll: 0 }) }, { first: 0, last: 3, before: 0, after: 0 });
  A.equal(visible_rows({ count: 100, row_height: 10, height: 50, scroll: 500 }).first, 46, 'four either side by default');
  A.equal(visible_rows({ count: 1_000_000, row_height: 10, height: 50, scroll: 0 }).last, 10);
  A.ok(Object.isFrozen(visible_rows({ count: 1, row_height: 1, height: 1, scroll: 0 })));
});

test('visible_rows refuses what is not a size', () => {
  const ok = { count: 1, row_height: 1, height: 1, scroll: 0 };
  A.throws(() => visible_rows(null), /give \{ count/);
  for (const [k, bad] of [['count', -1], ['count', 1.5], ['count', '3'], ['row_height', 0], ['height', 0], ['scroll', -1], ['scroll', NaN], ['extra', -1], ['count', 2 ** 60]]) {
    A.throws(() => visible_rows({ ...ok, [k]: bad }), new RegExp(`visible_rows: ${k}`), `${k} ${bad}`);
  }
  A.throws(() => visible_rows({ ...ok, count: 1_000_001, row_height: 10 }), /more than 10,000,000 px/);
  A.ok(visible_rows({ ...ok, count: 1_000_000, row_height: 10 }));
});

const Notice = record('Row_Notice', { Id: Natural, Title: string_type('Row_Title') });
const Notices = list_type('Row_Notices', Notice, { max: 200_000 });
const many = Notices.make(Array.from({ length: 100_000 }, (_, i) => Notice.make({ Id: i, Title: `Notice ${i}` })));
const Board = component('Long_Board', {
  props: record('Long_Board_Props', {}),
  state: record('Long_Board_State', { Scroll: Natural }),
  init: () => Board.state.make({ Scroll: 0 }),
  messages: { Scrolled: Natural },
  update: (s, _m, top) => Board.state.make({ Scroll: top }),
  view: (_p, s, send) => scrolling_rows({
    count: many.length, row_height: 20, height: 200, scroll: s.Scroll, extra: 2,
    on_scroll: (top) => send('Scrolled', top),
    row: (i) => h('li', { key: many[i].Id }, many[i].Title),
    attributes: { class: 'board' },
  }),
});

test('a hundred thousand rows, a window of them on the page', () => {
  const page = render(Board, {});
  const box = page.find('ul.board');
  A.ok(box);
  A.equal(page.find_all('li').length, 2 + 13);
  const [before] = page.find_all('li.spacer');
  A.equal(before.getAttribute('aria-hidden'), 'true');
  A.equal(before.style.getPropertyValue('height'), '0px');
  A.equal(page.find_all('li.spacer')[1].style.getPropertyValue('height'), `${(100_000 - 13) * 20}px`);
  A.equal(page.text_of(page.find_all('li')[1]), 'Notice 0');
  page.scroll(box, 20_000);
  A.equal(page.state().Scroll, 20_000);
  const rows = page.find_all('li').filter((li) => !li.hasAttribute('class'));
  A.equal(page.text_of(rows[0]), 'Notice 998');
  A.equal(rows.length, 15);
  A.equal(page.find_all('li.spacer')[0].style.getPropertyValue('height'), `${998 * 20}px`);
  page.scroll(box, 20_010.7);
  A.equal(page.state().Scroll, 20_010, 'whole pixels');
  const changes = page.document.changes;
  page.scroll(box, 20_011);
  A.ok(page.document.changes - changes < 5, 'a small scroll changes little');
  box.fire('scroll', { target: { scrollTop: -5 } });
  box.fire('scroll', { target: { scrollTop: 'x' } });
  box.fire('scroll', { target: null });
  box.fire('scroll', { target: { scrollTop: 20_000_000 } });
  A.equal(page.state().Scroll, 20_011, 'what is not a scroll position is not sent');
  box.fire('scroll', { target: { scrollTop: 10_000_000 } });
  A.equal(page.state().Scroll, 10_000_000, 'the furthest a box may scroll');
  box.fire('scroll', { target: { scrollTop: 0 } });
  A.equal(page.state().Scroll, 0, 'and the top');
  A.deepEqual(page.errors, []);
});

test('the box may be a list, a table body or a division', () => {
  const row = (/** @type {number} */ i) => h('tr', { key: i }, h('td', null, `${i}`));
  const at = { count: 5, row_height: 10, height: 20, scroll: 0, on_scroll() {} };
  const t = scrolling_rows({ ...at, row, tag: 'tbody' });
  A.equal(t.tag, 'tbody');
  A.equal(t.children[0].tag, 'tr');
  A.equal(scrolling_rows({ ...at, row: (i) => h('li', { key: i }), tag: 'ol' }).children[0].tag, 'li');
  A.equal(scrolling_rows({ ...at, row: (i) => h('div', { key: i }), tag: 'div' }).children[0].tag, 'div');
  A.throws(() => scrolling_rows({ ...at, row, tag: 'table' }), /a ul, ol, div or tbody/);
  A.throws(() => scrolling_rows(null), /plain object/);
  A.throws(() => scrolling_rows({ ...at, row, colour: 1 }), /no option colour/);
  A.throws(() => scrolling_rows({ ...at, row: 1 }), /row must be a function/);
  A.throws(() => scrolling_rows({ ...at, row, on_scroll: 1 }), /on_scroll must be a function/);
  A.throws(() => scrolling_rows({ ...at, row, attributes: [] }), /attributes must be a plain object/);
  A.throws(() => scrolling_rows({ ...at, row: () => h('li') }), /row 0 must be an element with a key/);
  A.throws(() => scrolling_rows({ ...at, row: () => null }), /row 0 must be an element with a key/);
  A.throws(() => scrolling_rows({ ...at, row: () => 'text' }), /row 0/);
  A.throws(() => scrolling_rows({ ...at, row, count: -1 }), /count/);
});

test('lengths are set through the style, never as a style attribute', () => {
  A.throws(() => h('div', { style: 'height: 10px' }), /no attribute style/);
  A.throws(() => h('div', { height_px: '10' }), /height_px must be a number of pixels/);
  A.throws(() => h('div', { height_px: -1 }), Constraint_Error);
  A.throws(() => h('div', { width_px: 10_000_001 }), Constraint_Error);
  A.throws(() => h('div', { width_px: NaN }), Constraint_Error);
  A.equal(h('div', { width_px: 0 }).attrs.width_px, '0');
  const Box = component('Sized_Box', {
    props: record('Sized_Props', {}),
    state: record('Sized_State', { W: Natural }),
    init: () => Box.state.make({ W: 5 }),
    messages: { W: Natural },
    update: (_s, _m, w) => Box.state.make({ W: w }),
    view: (_p, s) => h('div', s.W === 0 ? null : { width_px: s.W }),
  });
  const page = render(Box, {});
  const div = page.find('div');
  A.equal(div.style.getPropertyValue('width'), '5px');
  A.equal(div.hasAttribute('width_px'), false);
  A.match(page.html(), /style="width: 5px"/);
  page.send('W', 7);
  A.equal(div.style.getPropertyValue('width'), '7px');
  page.send('W', 0);
  A.equal(div.style.getPropertyValue('width'), '');
  A.ok(Program_Error);
});
