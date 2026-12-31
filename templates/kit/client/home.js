// @ts-check
// The front page: the site's welcome, where to go, and (when the site has
// comments) the front page's own comments.

import { component, h, record, Boolean } from '../firmamentum/index.js';
import { Me } from '../shared/types.js';
import { app } from './shell.js';
import { paragraphs } from './parts.js';
import { Comments_Box, Box_Props, box_props } from './comments.js';

const Home_Props = record('Home_Props', { Me, Has_Box: Boolean, Box: Box_Props });

const Home_Page = component('Home_Page', {
  props: Home_Props,
  state: record('Home_State', {}),
  init: () => Home_Page.state.make({}),
  messages: {},
  update: (s) => s,
  view(p) {
    const site = app.site;
    const on = (/** @type {string} */ f) => site.Features.includes(f);
    const go = [
      on('Forum') ? h('li', null, app.link('Forum', null, 'The forum')) : null,
      on('Social') ? h('li', null, app.link(p.Me.Signed_In ? 'Feed' : 'Everyone', { Before: 0 }, p.Me.Signed_In ? 'Your feed' : 'What people are saying')) : null,
      on('Mail') && p.Me.Signed_In ? h('li', null, app.link('Mailbox', { Folder: 'Inbox', Page: 1 }, 'Your mail')) : null,
      !p.Me.Signed_In ? h('li', null, app.link('Sign_In', null, 'Sign in')) : null,
      !p.Me.Signed_In && site.Open_Sign_Up ? h('li', null, app.link('Sign_Up', null, 'Join')) : null,
      p.Me.Signed_In ? h('li', null, app.link('Account', null, 'Your account')) : null,
    ];
    return h('section', { class: 'page home' },
      h('h1', null, site.Title),
      site.Tagline !== '' ? h('p', { class: 'tagline' }, site.Tagline) : null,
      ...paragraphs(site.Welcome),
      h('ul', { class: 'go' }, ...go),
      p.Has_Box ? h(Comments_Box, p.Box) : null);
  },
});

const Empty_Box = () => Box_Props.make({ Thread: 'home', Comments: Box_Props.field_type('Comments').make([]), Me: app.me, Limit: app.site.Limits.Comment });

export const home_page = {
  routes: ['Home'],
  async load() {
    if (!app.site.Features.includes('Comments')) return { ok: true, component: Home_Page, props: { Me: app.me, Has_Box: false, Box: Empty_Box() } };
    const b = await box_props('home');
    if (!b.ok) return b;
    return { ok: true, component: Home_Page, props: { Me: app.me, Has_Box: true, Box: b.value } };
  },
};
