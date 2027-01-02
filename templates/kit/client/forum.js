// @ts-check
// The forum: its categories, a category's topics, a topic's posts.

import { component, h, record, form, text_field, string_type, Natural, Boolean } from '../firmamentum/index.js';
import {
  Me, Categories, Topic_Page, Thread_Page, New_Topic, New_Reply, Reply_Edit, Which, Lock, Nothing,
  Topic_Title, Forum_Text,
} from '../shared/types.js';
import { app } from './shell.js';
import { form_page, ago, who, pager, paragraphs, acting } from './parts.js';

const Problem_Text = string_type('Forum_Problem', { max: 300 });

const Forum_Page = component('Forum_Page', {
  props: record('Forum_Props', { Categories }),
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view: (p) => h('section', { class: 'page forum' },
    h('h1', null, 'Forum'),
    h('ul', { class: 'categories' }, p.Categories.map((c) => h('li', { key: c.Key },
      h('h2', null, app.link('Category', { Key: c.Key, Page: 1 }, c.Title)),
      c.About !== '' ? h('p', null, c.About) : null,
      h('p', { class: 'count' }, c.Topics === 1 ? '1 topic' : `${c.Topics} topics`))))),
});

const Topic_Form = form('Topic_Form', {
  Title: text_field(Topic_Title, { label: 'Title' }),
  Text: text_field(Forum_Text, { label: 'What you want to say', multiline: true }),
});

const Category_Props = record('Category_Props', { Page: Topic_Page, Me });
const New_Topic_Part = form_page('New_Topic_Part', {
  props: Category_Props,
  form: Topic_Form,
  title: 'Start a topic',
  heading: 'h2',
  submit_label: 'Start the topic',
  act: (v, p) => app.act('/api/forum/topics/new', New_Topic, New_Topic.make({ Category: p.Page.Category.Key, Title: v.Title, Text: v.Text })),
  after: (_v, p) => app.go(app.route('Category', { Key: p.Page.Category.Key, Page: 1 })),
});

const Category_Page = component('Category_Page', {
  props: Category_Props,
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view: (p) => {
    const c = p.Page.Category;
    return h('section', { class: 'page category' },
      h('p', { class: 'crumbs' }, app.link('Forum', null, 'Forum')),
      h('h1', null, c.Title),
      c.About !== '' ? h('p', { class: 'about' }, c.About) : null,
      p.Page.Topics.length === 0
        ? h('p', { class: 'none' }, 'No topics yet.')
        : h('table', { class: 'topics' },
          h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Topic'), h('th', { scope: 'col' }, 'Replies'), h('th', { scope: 'col' }, 'Last'))),
          h('tbody', null, p.Page.Topics.map((t) => h('tr', { key: t.Id },
            h('td', null, app.link('Topic', { Id: t.Id, Page: 1 }, t.Title), t.Locked ? h('span', { class: 'locked' }, ' (locked)') : null,
              h('br'), h('small', null, `by ${t.Display}${t.Author === '' ? '' : ` @${t.Author}`}`)),
            h('td', null, String(t.Replies)),
            h('td', null, ago(t.Last)))))),
      pager(p.Page.Page, p.Page.Pages, (n) => app.link('Category', { Key: c.Key, Page: n }, n < p.Page.Page ? 'Newer' : 'Older')),
      p.Me.Signed_In ? h(New_Topic_Part, p) : h('p', null, app.link('Sign_In', null, 'Sign in'), ' to start a topic.'));
  },
});

const Reply_Form = form('Reply_Form', { Text: text_field(Forum_Text, { label: 'Your reply', multiline: true }) });
const Edit_Form = form('Post_Edit_Form', { Text: text_field(Forum_Text, { label: 'The post', multiline: true }) });
const Topic_Props = record('Topic_Props', { Page: Thread_Page, Me });
const Topic_State = record('Topic_State', { Reply: Reply_Form.Draft, Editing: Natural, Edit: Edit_Form.Draft, Problem: Problem_Text, Busy: Boolean });

const Topic_View = component('Topic_View', {
  props: Topic_Props,
  state: Topic_State,
  init: () => Topic_State.make({ Reply: Reply_Form.empty(), Editing: 0, Edit: Edit_Form.empty(), Problem: '', Busy: false }),
  messages: {
    Reply_Edit: Reply_Form.Edit, Reply_Invalid: null, Edit_Of: Natural, Edit_Edit: Edit_Form.Edit, Edit_Invalid: null,
    Start: null, Failed: Problem_Text, Replied: null, Changed: null, Done: null,
  },
  update(s, m, v, p) {
    switch (m) {
      case 'Reply_Edit': return Topic_State.with(s, { Reply: Reply_Form.edit(s.Reply, v) });
      case 'Reply_Invalid': return Topic_State.with(s, { Reply: Reply_Form.tried(s.Reply) });
      case 'Edit_Of': {
        const r = p.Page.Replies.find((/** @type {any} */ x) => x.Id === v);
        return Topic_State.with(s, { Editing: v, Problem: '', Edit: Edit_Form.edit(Edit_Form.empty(), Edit_Form.Edit.make({ Field: 'Text', Text: r ? r.Text : '' })) });
      }
      case 'Edit_Edit': return Topic_State.with(s, { Edit: Edit_Form.edit(s.Edit, v) });
      case 'Edit_Invalid': return Topic_State.with(s, { Edit: Edit_Form.tried(s.Edit) });
      case 'Start': return Topic_State.with(s, { Busy: true, Problem: '' });
      case 'Replied': return Topic_State.with(s, { Reply: Reply_Form.empty(), Busy: false });
      case 'Changed': return Topic_State.with(s, { Editing: 0, Busy: false });
      case 'Done': return Topic_State.with(s, { Busy: false });
      default: return Topic_State.with(s, { Busy: false, Problem: v });
    }
  },
  view(p, s, send) {
    const t = p.Page.Topic;
    const here = (/** @type {number} */ n) => app.route('Topic', { Id: t.Id, Page: n });
    const can_reply = p.Me.Signed_In && (!t.Locked || p.Me.Admin);
    return h('section', { class: 'page topic' },
      h('p', { class: 'crumbs' }, app.link('Forum', null, 'Forum'), ' › ', app.link('Category', { Key: t.Category, Page: 1 }, 'Back to the topics')),
      h('h1', null, t.Title, t.Locked ? h('span', { class: 'locked' }, ' (locked)') : null),
      p.Me.Admin ? h('p', { class: 'actions' }, h('button', {
        class: 'link', on_click: () => acting(send, app.act('/api/forum/lock', Lock, Lock.make({ Id: t.Id, Locked: !t.Locked })), 'Done'),
      }, t.Locked ? 'Unlock the topic' : 'Lock the topic')) : null,
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      h('ol', { class: 'posts' }, p.Page.Replies.map((r) => h('li', { key: r.Id, class: 'post', id: `post-${r.Id}` },
        r.Deleted ? h('p', { class: 'gone' }, 'This post was taken down.') : h('article', null,
          h('header', null, ...who(r.Display, r.Author), ' ', ago(r.Posted), r.Edited ? h('span', { class: 'edited' }, ' (edited)') : null),
          s.Editing === r.Id
            ? Edit_Form.view(s.Edit, {
              edit: (/** @type {any} */ e) => send('Edit_Edit', e),
              invalid: () => send('Edit_Invalid'),
              submit: (/** @type {any} */ v) => acting(send, app.act('/api/forum/replies/edit', Reply_Edit, Reply_Edit.make({ Id: r.Id, Text: v.Text })), 'Changed'),
            }, { submit_label: 'Save', busy: s.Busy, id: `edit-${r.Id}` })
            : h('div', { class: 'text' }, ...paragraphs(r.Text)),
          p.Me.Signed_In && (r.Author === p.Me.Name || p.Me.Admin) ? h('p', { class: 'actions' },
            r.Author === p.Me.Name ? h('button', { class: 'link', on_click: () => send('Edit_Of', s.Editing === r.Id ? 0 : r.Id) }, s.Editing === r.Id ? 'Cancel' : 'Edit') : null,
            h('button', { class: 'link danger', on_click: () => acting(send, app.act('/api/forum/replies/delete', Which, Which.make({ Id: r.Id })), 'Done') }, 'Delete')) : null)))),
      pager(p.Page.Page, p.Page.Pages, (n) => app.router.link(here(n), {}, n < p.Page.Page ? 'Earlier' : 'Later')),
      can_reply
        ? h('section', { class: 'reply' }, h('h2', null, 'Reply'), Reply_Form.view(s.Reply, {
          edit: (/** @type {any} */ e) => send('Reply_Edit', e),
          invalid: () => send('Reply_Invalid'),
          submit: (/** @type {any} */ v) => acting(send, app.act('/api/forum/replies/new', New_Reply, New_Reply.make({ Topic: t.Id, Text: v.Text })),
            'Replied', () => {
              // To the last page: the opening post, the replies and this one.
              const last = here(Math.ceil((t.Replies + 2) / 20));
              return app.at(last) ? app.reload() : app.go(last);
            }),
        }, { submit_label: 'Post the reply', busy: s.Busy }))
        : !p.Me.Signed_In ? h('p', null, app.link('Sign_In', null, 'Sign in'), ' to reply.') : h('p', null, 'This topic is locked.'));
  },
});

export const forum_pages = {
  feature: 'Forum',
  routes: ['Forum', 'Category', 'Topic'],
  /** @param {any} route */
  async load(route) {
    if (route.Name === 'Forum') {
      const c = await app.get('/api/forum/categories', Categories);
      return c.ok ? { ok: true, component: Forum_Page, props: { Categories: c.value } } : c;
    }
    if (route.Name === 'Category') {
      const { Key, Page } = route.Params;
      const t = await app.get(`/api/forum/topics?category=${encodeURIComponent(Key)}&page=${Page}`, Topic_Page);
      return t.ok ? { ok: true, component: Category_Page, props: { Page: t.value, Me: app.me } } : t;
    }
    const { Id, Page } = route.Params;
    const t = await app.get(`/api/forum/topic?id=${Id}&page=${Page}`, Thread_Page);
    return t.ok ? { ok: true, component: Topic_View, props: { Page: t.value, Me: app.me } } : t;
  },
};
