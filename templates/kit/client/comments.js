// @ts-check
// A box of comments for one thread, replies nested beneath what they
// answer. It works inside a site made from a template, and on any other
// page of the same site through embed.js.

import { component, h, record, form, text_field, string_type, Natural, Boolean } from '../firmamentum/index.js';
import { Me, Thread, Comments, New_Comment, Comment_Edit, Which, Public_Site } from '../shared/types.js';
import { app } from './shell.js';
import { ago, paragraphs } from './parts.js';

const Problem_Text = string_type('Comment_Problem', { max: 300 });
const Writing = form('Writing', { Text: text_field(string_type('Comment_Draft', { min: 1, max: 5000 }), { label: 'Your comment', multiline: true }) });
const Answer = form('Answer', { Text: text_field(string_type('Answer_Draft', { min: 1, max: 5000 }), { label: 'Your reply', multiline: true }) });
const Change = form('Change', { Text: text_field(string_type('Change_Draft', { min: 1, max: 5000 }), { label: 'The comment', multiline: true }) });

export const Box_Props = record('Box_Props', { Thread, Comments, Me, Limit: Public_Site.field_type('Limits').field_type('Comment') });
const State = record('Box_State', {
  New: Writing.Draft,
  Replying: Natural,       //  the comment answered, or 0
  Reply: Answer.Draft,
  Editing: Natural,        //  the comment changed, or 0
  Edit: Change.Draft,
  Problem: Problem_Text,
  Busy: Boolean,
});

/** Send an action; on success reload the comments, else show why. @param {Function} send @param {Promise<any>} doing @param {string} [then] */
function acting(send, doing, then) {
  send('Start');
  doing.then((r) => {
    if (!r.Ok) send('Failed', r.Problem);
    else {
      if (then) send(then);
      app.reload();
    }
  });
}

export const Comments_Box = component('Comments_Box', {
  props: Box_Props,
  state: State,
  init: () => State.make({ New: Writing.empty(), Replying: 0, Reply: Answer.empty(), Editing: 0, Edit: Change.empty(), Problem: '', Busy: false }),
  messages: {
    New_Edit: Writing.Edit, New_Invalid: null, Reply_To: Natural, Reply_Edit: Answer.Edit, Reply_Invalid: null,
    Edit_Of: Natural, Edit_Edit: Change.Edit, Edit_Invalid: null, Start: null, Failed: Problem_Text, Cleared: null,
  },
  update(s, m, v, p) {
    switch (m) {
      case 'New_Edit': return State.with(s, { New: Writing.edit(s.New, v) });
      case 'New_Invalid': return State.with(s, { New: Writing.tried(s.New) });
      case 'Reply_To': return State.with(s, { Replying: v, Reply: Answer.empty(), Editing: 0, Problem: '' });
      case 'Reply_Edit': return State.with(s, { Reply: Answer.edit(s.Reply, v) });
      case 'Reply_Invalid': return State.with(s, { Reply: Answer.tried(s.Reply) });
      case 'Edit_Of': {
        const c = p.Comments.find((/** @type {any} */ x) => x.Id === v);
        const text = c ? c.Text : '';
        return State.with(s, { Editing: v, Replying: 0, Problem: '', Edit: Change.edit(Change.empty(), Change.Edit.make({ Field: 'Text', Text: text })) });
      }
      case 'Edit_Edit': return State.with(s, { Edit: Change.edit(s.Edit, v) });
      case 'Edit_Invalid': return State.with(s, { Edit: Change.tried(s.Edit) });
      case 'Start': return State.with(s, { Busy: true, Problem: '' });
      case 'Failed': return State.with(s, { Busy: false, Problem: v });
      default: return State.with(s, { New: Writing.empty(), Replying: 0, Editing: 0, Busy: false, Problem: '' });
    }
  },
  view(p, s, send) {
    const live = p.Comments.filter((/** @type {any} */ c) => !c.Deleted).length;
    /** @param {number} parent @param {number} depth @returns {any} */
    const level = (parent, depth) => {
      const here = p.Comments.filter((/** @type {any} */ c) => c.Parent === parent);
      if (here.length === 0) return null;
      return h('ol', { class: depth === 0 ? 'comments' : 'replies' }, here.map((/** @type {any} */ c) => h('li', { key: c.Id, class: 'comment', id: `comment-${c.Id}` },
        c.Deleted
          ? h('p', { class: 'gone' }, 'This comment was taken down.')
          : h('article', null,
            h('header', null, h('strong', null, c.Display), ' ', ago(c.Posted), c.Edited ? h('span', { class: 'edited' }, ' (edited)') : null),
            s.Editing === c.Id
              ? Change.view(s.Edit, {
                edit: (/** @type {any} */ e) => send('Edit_Edit', e),
                invalid: () => send('Edit_Invalid'),
                submit: (/** @type {any} */ v) => acting(send, app.act('/api/comments/edit', Comment_Edit, Comment_Edit.make({ Id: c.Id, Text: v.Text })), 'Cleared'),
              }, { submit_label: 'Save', busy: s.Busy, id: `change-${c.Id}` })
              : h('div', { class: 'text' }, ...paragraphs(c.Text)),
            p.Me.Signed_In ? h('p', { class: 'actions' },
              h('button', { class: 'link', on_click: () => send('Reply_To', s.Replying === c.Id ? 0 : c.Id) }, s.Replying === c.Id ? 'Cancel' : 'Reply'),
              c.Author === p.Me.Name ? h('button', { class: 'link', on_click: () => send('Edit_Of', s.Editing === c.Id ? 0 : c.Id) }, s.Editing === c.Id ? 'Cancel' : 'Edit') : null,
              c.Author === p.Me.Name || p.Me.Admin
                ? h('button', { class: 'link danger', on_click: () => acting(send, app.act('/api/comments/delete', Which, Which.make({ Id: c.Id })), 'Cleared') }, 'Delete')
                : null) : null,
            s.Replying === c.Id ? Answer.view(s.Reply, {
              edit: (/** @type {any} */ e) => send('Reply_Edit', e),
              invalid: () => send('Reply_Invalid'),
              submit: (/** @type {any} */ v) => acting(send, app.act('/api/comments/new', New_Comment, New_Comment.make({ Thread: p.Thread, Parent: c.Id, Text: v.Text })), 'Cleared'),
            }, { submit_label: 'Reply', busy: s.Busy, id: `answer-${c.Id}` }) : null),
        level(c.Id, depth + 1))));
    };
    return h('section', { class: 'comments-box', 'aria-label': 'Comments' },
      h('h2', null, live === 1 ? '1 comment' : `${live} comments`),
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      p.Me.Signed_In
        ? Writing.view(s.New, {
          edit: (/** @type {any} */ e) => send('New_Edit', e),
          invalid: () => send('New_Invalid'),
          submit: (/** @type {any} */ v) => acting(send, app.act('/api/comments/new', New_Comment, New_Comment.make({ Thread: p.Thread, Parent: 0, Text: v.Text })), 'Cleared'),
        }, { submit_label: 'Post the comment', busy: s.Busy, id: `writing-${p.Thread.toLowerCase().replace(/[^a-z0-9-]/g, '-')}` })
        : h('p', { class: 'sign-in-to-comment' }, h('a', { href: '/#/sign-in' }, 'Sign in'), ' to comment.'),
      level(0, 0) ?? h('p', { class: 'none' }, 'No comments yet.'));
  },
});

/** The props for THREAD's box, from the server. @param {string} thread */
export async function box_props(thread) {
  const list = await app.get(`/api/comments?thread=${encodeURIComponent(thread)}`, Comments);
  if (!list.ok) return list;
  return { ok: true, value: Box_Props.make({ Thread: thread, Comments: list.value, Me: app.me, Limit: app.site.Limits.Comment }) };
}
