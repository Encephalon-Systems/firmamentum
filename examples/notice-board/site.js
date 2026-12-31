// The header every page of the site shares: its name, the pages, and a
// clock that ticks each second.
import { h, component, record, enumeration, Time, clock, format_time, mount } from './firmamentum/index.js';

export const Page = enumeration('Page', ['Home', 'About']);

const PAGES = [
  ['Home', 'index.html', 'Notices'],
  ['About', 'about.html', 'About'],
];

export const Header = component('Header', {
  props: record('Header_Props', { Current: Page }),
  state: record('Header_State', { Now: Time }),
  init: () => Header.state.make({ Now: clock() }),
  messages: { Tick: Time },
  every: { Tick: 1000 },
  update: (state, _name, now) => Header.state.with(state, { Now: now }),
  view: (props, state) =>
    h('header', { class: 'site-header' },
      h('a', { href: 'index.html', class: 'site-name' }, 'Notice board'),
      h('nav', { 'aria-label': 'Pages' },
        PAGES.map(([page, href, label]) =>
          h('a', { key: page, href, 'aria-current': page === props.Current ? 'page' : false }, label))),
      h('time', { class: 'clock', datetime: new Date(state.Now.Milliseconds).toISOString() },
        format_time(state.Now))),
});

/** Show the header in Element, Current naming this page. */
export function start_header(element, current) {
  return mount(Header, { Current: current }, element);
}
