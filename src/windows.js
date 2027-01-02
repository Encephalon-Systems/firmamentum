// @ts-check
// Long lists drawn a window at a time: only the rows that can be seen
// (and a few either side) are on the page, with a spacer above and below
// standing for the rest, so a list of a hundred thousand notices costs what
// a list of thirty does.
//
// The rows are all ROW_HEIGHT pixels tall, and the list's box is HEIGHT
// pixels tall in the page's style sheet. The component keeps how far the
// box is scrolled, from its on_scroll:
//
//   state:    record(..., { Scroll: Natural, ... })
//   messages: { Scrolled: Natural, ... }
//   view:     scrolling_rows({ count: notices.length, row_height: 48, height: 480,
//                              scroll: s.Scroll, on_scroll: (top) => send('Scrolled', top),
//                              row: (i) => h('li', { key: notices[i].Id }, notices[i].Title) })

import { Program_Error, shown } from './errors.js';
import { h } from './ui.js';
import { freeze, own, own_keys, is_array, get_prototype, is_safe_integer, set_has, push_own, OBJECT_PROTOTYPE, is_plain, math_floor, math_ceil, math_max, math_min } from './primordials.js';


/** @param {any} v @param {number} least */
const whole = (v, least) => typeof v === 'number' && is_safe_integer(v) && v >= least;

/**
 * Which rows of COUNT are in view: first .. last - 1, and the height in
 * pixels of the spacers before and after them.
 *   count       how many rows there are
 *   row_height  each row's height in pixels (from 1)
 *   height      the box's height in pixels (from 1)
 *   scroll      how far it is scrolled, in pixels (past the end reads as the end)
 *   extra       rows drawn beyond each edge, so a quick scroll shows no gap (by default 4)
 * @param {{ count: number, row_height: number, height: number, scroll: number, extra?: number }} at
 */
export function visible_rows(at) {
  if (!is_plain(at)) throw new Program_Error('visible_rows: give { count, row_height, height, scroll }');
  const count = own(at, 'count');
  const row_height = own(at, 'row_height');
  const height = own(at, 'height');
  const scroll = own(at, 'scroll');
  const extra = own(at, 'extra') ?? 4;
  if (!whole(count, 0)) throw new Program_Error(`visible_rows: count ${shown(count)} must be a whole number`);
  if (!whole(row_height, 1)) throw new Program_Error(`visible_rows: row_height ${shown(row_height)} must be a whole number from 1`);
  if (!whole(height, 1)) throw new Program_Error(`visible_rows: height ${shown(height)} must be a whole number from 1`);
  if (!whole(scroll, 0)) throw new Program_Error(`visible_rows: scroll ${shown(scroll)} must be a whole number from 0`);
  if (!whole(extra, 0)) throw new Program_Error(`visible_rows: extra ${shown(extra)} must be a whole number from 0`);
  if (count * row_height > 10_000_000) throw new Program_Error(`visible_rows: ${count} rows of ${row_height} px are more than 10,000,000 px`);
  const furthest = math_max(0, count * row_height - height);   //  how far the box can scroll
  const top_row = math_floor(math_min(scroll, furthest) / row_height);
  const shown_rows = math_ceil(height / row_height) + 1;
  const first = math_max(0, math_min(count, top_row - extra));
  const last = math_max(first, math_min(count, top_row + shown_rows + extra));
  return freeze({ first, last, before: first * row_height, after: (count - last) * row_height });
}

const OPTIONS = new Set(['count', 'row_height', 'height', 'scroll', 'extra', 'row', 'on_scroll', 'tag', 'attributes']);
const TAGS = new Set(['ul', 'ol', 'div', 'tbody']);

/**
 * The scrolling box: TAG (ul, ol, div or tbody; by default ul) holding a
 * spacer, the rows in view made by ROW(i), and a spacer. ON_SCROLL(top)
 * is given the box's scroll position, in whole pixels, as it changes.
 * ATTRIBUTES are the box's own (a class, say: its height is the style
 * sheet's).
 * @param {{ count: number, row_height: number, height: number, scroll: number, extra?: number,
 *           row: (i: number) => any, on_scroll: (top: number) => void, tag?: string, attributes?: Record<string, any> }} spec
 */
export function scrolling_rows(spec) {
  if (!is_plain(spec)) throw new Program_Error('scrolling_rows: give its spec as a plain object');
  const names = own_keys(spec);
  for (let i = 0; i < names.length; i++) {
    if (!set_has(OPTIONS, names[i])) throw new Program_Error(`scrolling_rows: no option ${String(names[i])}`);
  }
  const row = own(spec, 'row');
  const on_scroll = own(spec, 'on_scroll');
  if (typeof row !== 'function') throw new Program_Error('scrolling_rows: row must be a function');
  if (typeof on_scroll !== 'function') throw new Program_Error('scrolling_rows: on_scroll must be a function');
  const tag = own(spec, 'tag') ?? 'ul';
  if (!set_has(TAGS, tag)) throw new Program_Error(`scrolling_rows: the box is a ul, ol, div or tbody, not ${shown(tag)}`);
  const attributes = own(spec, 'attributes') ?? {};
  if (!is_plain(attributes)) throw new Program_Error('scrolling_rows: attributes must be a plain object');
  const range = visible_rows({
    count: own(spec, 'count'), row_height: own(spec, 'row_height'), height: own(spec, 'height'),
    scroll: own(spec, 'scroll'), extra: own(spec, 'extra') ?? 4,
  });
  // A spacer is a row of the box's own kind, hidden from screen readers.
  const spacer_tag = tag === 'ul' || tag === 'ol' ? 'li' : tag === 'tbody' ? 'tr' : 'div';
  /** @type {any[]} */
  const rows = [];
  push_own(rows, h(spacer_tag, { key: '\0before', 'aria-hidden': 'true', class: 'spacer', height_px: range.before }));
  for (let i = range.first; i < range.last; i++) {
    const r = row(i);
    if (r === null || typeof r !== 'object' || r.key === undefined) throw new Program_Error(`scrolling_rows: row ${i} must be an element with a key`);
    push_own(rows, r);
  }
  push_own(rows, h(spacer_tag, { key: '\0after', 'aria-hidden': 'true', class: 'spacer', height_px: range.after }));
  return h(tag, {
    ...attributes,
    on_scroll: (/** @type {any} */ e) => {
      const top = e?.target?.scrollTop;
      if (typeof top === 'number' && top >= 0 && top <= 10_000_000) on_scroll(math_floor(top) + 0);   //  never -0
    },
  }, rows);
}
