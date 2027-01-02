// @ts-check
// Parts every page uses: the header, the "not found" page, a page that is a
// form, a pager and a "how long ago".

import {
  component, h, record, string_type, Boolean, clock, format_ago, format_time, earlier,
} from '../firmamentum/index.js';
import { Me, Nothing } from '../shared/types.js';
import { app, Problem_Props } from './shell.js';

const Problem_Text = string_type('Problem_Text', { max: 300 });

export const Header = component('Header', {
  props: record('Header_Props', { Me, Current: string_type('Current', { max: 40 }) }),
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view(p) {
    const site = app.site;
    const on = (/** @type {string} */ f) => site.Features.includes(f);
    /** @param {string} name @param {Record<string, any> | null} params @param {string} label @param {string[]} also */
    const item = (name, params, label, also = []) => {
      const a = app.link(name, params, label);
      return h('li', { 'data-current': p.Current === name || also.includes(p.Current) ? 'yes' : false }, a);
    };
    const mine = p.Me.Signed_In
      ? [item('Account', null, p.Me.Display), h('li', null, h('button', { class: 'link', on_click: sign_out }, 'Sign out'))]
      : [item('Sign_In', null, 'Sign in'), site.Open_Sign_Up ? item('Sign_Up', null, 'Join') : null];
    return h('div', { class: 'bar' },
      h('p', { class: 'site-name' }, app.link('Home', null, site.Title)),
      h('nav', { 'aria-label': 'Main' },
        h('ul', null,
          on('Forum') ? item('Forum', null, 'Forum', ['Category', 'Topic']) : null,
          on('Social') ? item('Feed', { Before: 0 }, 'Feed', ['Everyone', 'Person']) : null,
          on('Mail') && p.Me.Signed_In ? item('Mailbox', { Folder: 'Inbox', Page: 1 }, 'Mail', ['Letter', 'Compose']) : null)),
      h('ul', { class: 'account' }, ...mine));
  },
});

/**
 * Do something the visitor asked for from a part of the page: say Start,
 * wait for DOING (an Outcome), do THEN (by default, bring the page up to
 * date), and say DONE; or say Failed with what went wrong. Says nothing to
 * a page the visitor has left.
 * @param {Function} send @param {Promise<any>} doing @param {string} done @param {() => any} [then]
 */
export async function acting(send, doing, done, then = () => app.reload()) {
  const page = app.shown;
  send('Start');
  const r = await doing;
  if (!r.Ok) {
    if (app.shown === page) send('Failed', r.Problem);
    return;
  }
  const problem = await then();
  if (app.shown !== page) return;
  send(done);
  if (typeof problem === 'string' && problem !== '') send('Failed', problem);
}

async function sign_out() {
  await app.act('/api/account/logout', Nothing, Nothing.make({}));
  await app.refresh_me();
  app.go(app.route('Home'));
}

export const Problem_Page = component('Problem_Page', {
  props: Problem_Props,
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view: (p) => h('section', { class: 'problem-page' },
    h('h1', null, 'Not here'),
    h('p', null, p.Problem),
    h('p', null, app.link('Home', null, 'Go to the start'))),
});

/**
 * A page that is a form: what it sends, where, and what then.
 * @param {string} name
 * @param {{ form: any, title: string, submit_label: string, intro?: (p: any) => any,
 *           act: (value: any, props: any) => Promise<any>, after: (value: any, props: any) => any,
 *           props?: any, below?: (p: any) => any, start?: (p: any) => any, heading?: string,
 *           keeps?: boolean }} o   KEEPS: what was typed stays once it is sent, as settings do
 */
export function form_page(name, o) {
  const State = record(`${name}_State`, { Draft: o.form.Draft, Problem: Problem_Text, Busy: Boolean });
  const c = component(name, {
    props: o.props ?? Nothing,
    state: State,
    init: (p) => State.make({ Draft: o.start ? o.start(p) : o.form.empty(), Problem: '', Busy: false }),
    messages: { Edit: o.form.Edit, Invalid: null, Start: null, Done: null, Failed: Problem_Text },
    update(s, m, v, p) {
      if (m === 'Edit') return State.with(s, { Draft: o.form.edit(s.Draft, v) });
      if (m === 'Invalid') return State.with(s, { Draft: o.form.tried(s.Draft), Problem: '' });
      if (m === 'Start') return State.with(s, { Busy: true, Problem: '' });
      if (m === 'Done') return o.keeps ? State.with(s, { Busy: false }) : c.init(p);
      return State.with(s, { Busy: false, Problem: v });
    },
    view: (p, s, send) => h('section', { class: `page ${name.toLowerCase().replace(/_/g, '-')}` },
      h(o.heading ?? 'h1', null, o.title),
      o.intro ? o.intro(p) : null,
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      o.form.view(s.Draft, {
        edit: (/** @type {any} */ e) => send('Edit', e),
        invalid: () => send('Invalid'),
        submit: (/** @type {any} */ v) => acting(send, o.act(v, p), 'Done', () => o.after(v, p)),
      }, { submit_label: o.submit_label, busy: s.Busy }),
      o.below ? o.below(p) : null),
  });
  return c;
}

/**
 * Whose something is: the name they chose, then the one that is theirs
 * alone (two people may choose the same). NAME is '' once they have left.
 * @param {string} display @param {string} name
 */
export const who = (display, name) => [h('strong', null, display), name === '' ? null : h('small', { class: 'handle' }, ` @${name}`)];

/** "5 minutes ago", as a <time> whose title is the date. @param {any} t */
export function ago(t) {
  const now = clock();
  return h('time', { title: format_time(t, { date: 'long', time: 'short' }) }, earlier(now, t) ? format_ago(now, now) : format_ago(t, now));
}

/** Links to the pages before and after PAGE of PAGES. @param {number} page @param {number} pages @param {(n: number) => any} link */
export function pager(page, pages, link) {
  if (pages <= 1) return null;
  return h('nav', { class: 'pager', 'aria-label': 'Pages' },
    page > 1 ? link(page - 1) : null,
    h('span', null, `Page ${page} of ${pages}`),
    page < pages ? link(page + 1) : null);
}

/** Text with its line breaks kept: one paragraph per blank-line-separated part. @param {string} text */
export function paragraphs(text) {
  return text.split(/\n{2,}/).filter((part) => part.trim() !== '').map((part) => h('p', null, part));
}
