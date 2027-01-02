// @ts-check
// The social pages: the feed of those one follows, everyone's posts, and
// a person's profile.

import { component, h, record, form, text_field, string_type, Boolean, enumeration } from '../firmamentum/index.js';
import { Me, Feed, Profile, New_Post, Follow, Like, Which, Post_Text } from '../shared/types.js';
import { app } from './shell.js';
import { ago, paragraphs, acting } from './parts.js';

const Problem_Text = string_type('Social_Problem', { max: 300 });
const Writing = form('Post_Form', { Text: text_field(Post_Text, { label: 'What is on your mind?', multiline: true }) });
const Which_Feed = enumeration('Which_Feed', ['Feed', 'Everyone']);

/** A list of posts, with likes and (for one's own) delete. @param {any} posts @param {any} me @param {Function} send */
function post_list(posts, me, send) {
  if (posts.length === 0) return h('p', { class: 'none' }, 'Nothing here yet.');
  return h('ol', { class: 'posts' }, posts.map((/** @type {any} */ p) => h('li', { key: p.Id, class: 'post' },
    h('article', null,
      h('header', null, app.link('Person', { Name: p.Author, Before: 0 }, p.Display), ' ', h('small', null, `@${p.Author}`), ' ', ago(p.Posted)),
      h('div', { class: 'text' }, ...paragraphs(p.Text)),
      h('p', { class: 'actions' },
        me.Signed_In
          ? h('button', {
            class: 'link like', 'aria-pressed': p.Liked ? 'true' : 'false',
            on_click: () => acting(send, app.act('/api/social/like', Like, Like.make({ Id: p.Id, On: !p.Liked })), 'Done'),
          }, p.Liked ? `Liked (${p.Likes})` : `Like (${p.Likes})`)
          : h('span', { class: 'likes' }, p.Likes === 1 ? '1 like' : `${p.Likes} likes`),
        me.Signed_In && (p.Author === me.Name || me.Admin)
          ? h('button', { class: 'link danger', on_click: () => acting(send, app.act('/api/social/posts/delete', Which, Which.make({ Id: p.Id })), 'Done') }, 'Delete')
          : null)))));
}

const Feed_Props = record('Feed_Props', { Feed, Me, Which: Which_Feed });
const Feed_State = record('Feed_State', { Draft: Writing.Draft, Problem: Problem_Text, Busy: Boolean });

const Feed_Page = component('Feed_Page', {
  props: Feed_Props,
  state: Feed_State,
  init: () => Feed_State.make({ Draft: Writing.empty(), Problem: '', Busy: false }),
  messages: { Edit: Writing.Edit, Invalid: null, Start: null, Done: null, Posted: null, Failed: Problem_Text },
  update(s, m, v) {
    if (m === 'Edit') return Feed_State.with(s, { Draft: Writing.edit(s.Draft, v) });
    if (m === 'Invalid') return Feed_State.with(s, { Draft: Writing.tried(s.Draft) });
    if (m === 'Start') return Feed_State.with(s, { Busy: true, Problem: '' });
    if (m === 'Done') return Feed_State.with(s, { Busy: false });
    if (m === 'Posted') return Feed_State.with(s, { Busy: false, Draft: Writing.empty() });
    return Feed_State.with(s, { Busy: false, Problem: v });
  },
  view(p, s, send) {
    const posts = p.Feed.Posts;
    const last = posts.length > 0 ? posts[posts.length - 1].Id : 0;
    return h('section', { class: 'page feed' },
      h('h1', null, p.Which === 'Feed' && p.Me.Signed_In ? 'Your feed' : 'Everyone'),
      p.Me.Signed_In ? h('p', { class: 'tabs' },
        p.Which === 'Feed' ? h('strong', null, 'Your feed') : app.link('Feed', { Before: 0 }, 'Your feed'), ' · ',
        p.Which === 'Everyone' ? h('strong', null, 'Everyone') : app.link('Everyone', { Before: 0 }, 'Everyone')) : null,
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      p.Me.Signed_In ? Writing.view(s.Draft, {
        edit: (/** @type {any} */ e) => send('Edit', e),
        invalid: () => send('Invalid'),
        submit: (/** @type {any} */ v) => acting(send, app.act('/api/social/posts/new', New_Post, New_Post.make({ Text: v.Text })), 'Posted'),
      }, { submit_label: 'Post', busy: s.Busy }) : h('p', null, app.link('Sign_In', null, 'Sign in'), ' to post.'),
      post_list(posts, p.Me, send),
      p.Feed.More ? h('p', { class: 'more' }, app.link(p.Which, { Before: last }, 'Older posts')) : null);
  },
});

const Person_Props = record('Person_Props', { Profile, Me });
const Person_State = record('Person_State', { Problem: Problem_Text, Busy: Boolean });

const Person_Page = component('Person_Page', {
  props: Person_Props,
  state: Person_State,
  init: () => Person_State.make({ Problem: '', Busy: false }),
  messages: { Start: null, Done: null, Failed: Problem_Text },
  update: (s, m, v) => Person_State.with(s, { Busy: m === 'Start', Problem: m === 'Failed' ? v : '' }),
  view(p, s, send) {
    const who = p.Profile;
    const last = who.Posts.length > 0 ? who.Posts[who.Posts.length - 1].Id : 0;
    return h('section', { class: 'page person' },
      h('h1', null, who.Display),
      h('p', { class: 'handle' }, `@${who.Name} · joined `, ago(who.Joined)),
      who.About !== '' ? h('p', { class: 'about' }, who.About) : null,
      h('p', { class: 'counts' }, `${who.Followers} following them · following ${who.Following}`),
      p.Me.Signed_In && p.Me.Name !== who.Name ? h('p', null, h('button', {
        'aria-pressed': who.Followed ? 'true' : 'false', disabled: s.Busy,
        on_click: () => acting(send, app.act('/api/social/follow', Follow, Follow.make({ Name: who.Name, On: !who.Followed })), 'Done'),
      }, who.Followed ? 'Following' : 'Follow')) : null,
      p.Me.Name === who.Name ? h('p', null, app.link('Account', null, 'Change what it says about you')) : null,
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      h('h2', null, 'Posts'),
      post_list(who.Posts, p.Me, send),
      who.More ? h('p', { class: 'more' }, app.link('Person', { Name: who.Name, Before: last }, 'Older posts')) : null);
  },
});

export const social_pages = {
  feature: 'Social',
  routes: ['Feed', 'Everyone', 'Person'],
  /** @param {any} route */
  async load(route) {
    const before = route.Params.Before;
    const after = before > 0 ? `before=${before}` : '';
    if (route.Name === 'Person') {
      const r = await app.get(`/api/social/profile?name=${encodeURIComponent(route.Params.Name)}${after ? `&${after}` : ''}`, Profile);
      return r.ok ? { ok: true, component: Person_Page, props: { Profile: r.value, Me: app.me } } : r;
    }
    const everyone = route.Name === 'Everyone' || !app.me.Signed_In;
    const q = [everyone ? 'everyone=1' : '', after].filter((x) => x !== '').join('&');
    const r = await app.get(`/api/social/feed${q ? `?${q}` : ''}`, Feed);
    return r.ok ? { ok: true, component: Feed_Page, props: { Feed: r.value, Me: app.me, Which: everyone ? 'Everyone' : 'Feed' } } : r;
  },
};


