// @ts-check
// Mail between the site's accounts: the inbox and sent folders, a letter,
// and writing one.

import { component, h, record, form, text_field, string_type, Boolean } from '../firmamentum/index.js';
import { Box, Letter, New_Letter, Which, Recipients, Subject, Mail_Text, Name, Nothing } from '../shared/types.js';
import { app } from './shell.js';
import { form_page, ago, who, pager, paragraphs } from './parts.js';

const Problem_Text = string_type('Mail_Problem', { max: 300 });

const Box_Page = component('Box_Page', {
  props: record('Box_Props', { Box }),
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view(p) {
    const b = p.Box;
    const tab = (/** @type {string} */ f, /** @type {string} */ label) => (b.Folder === f
      ? h('strong', { 'aria-current': 'page' }, label)
      : app.link('Mailbox', { Folder: f, Page: 1 }, label));
    return h('section', { class: 'page mailbox' },
      h('h1', null, b.Folder === 'Inbox' ? 'Inbox' : 'Sent'),
      h('p', { class: 'tabs' }, tab('Inbox', b.Unread > 0 ? `Inbox (${b.Unread} new)` : 'Inbox'), ' · ', tab('Sent', 'Sent'), ' · ',
        app.link('Compose', null, 'Write a letter')),
      b.Letters.length === 0 ? h('p', { class: 'none' }, 'No letters.') : h('table', { class: 'letters' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, b.Folder === 'Inbox' ? 'From' : 'To'), h('th', { scope: 'col' }, 'Subject'), h('th', { scope: 'col' }, 'Sent'))),
        h('tbody', null, b.Letters.map((l) => h('tr', { key: l.Id, class: l.Read ? 'read' : 'unread' },
          h('td', null, ...(b.Folder === 'Inbox' ? who(l.From_Display, l.From) : [l.To.join(', ')])),
          h('td', null, app.link('Letter', { Id: l.Id }, l.Subject === '' ? '(no subject)' : l.Subject), l.Read ? null : h('span', { class: 'new' }, ' new')),
          h('td', null, ago(l.Sent)))))),
      pager(b.Page, b.Pages, (n) => app.link('Mailbox', { Folder: b.Folder, Page: n }, n < b.Page ? 'Newer' : 'Older')));
  },
});

/** A reply's subject: "Re: " once. @param {string} s */
const re = (s) => [.../^re:/i.test(s) ? s : `Re: ${s}`].slice(0, 200).join('');   //  by characters: never half an emoji

/** The letter the next Compose page starts from (a reply), if any. */
let starting = { To: '', Subject: '', Text: '' };

const Letter_State = record('Letter_State', { Problem: Problem_Text, Busy: Boolean });
const Letter_Page = component('Letter_Page', {
  props: record('Letter_Props', { Letter }),
  state: Letter_State,
  init: () => Letter_State.make({ Problem: '', Busy: false }),
  messages: { Start: null, Failed: Problem_Text },
  update: (s, m, v) => (m === 'Start' ? Letter_State.with(s, { Busy: true, Problem: '' }) : Letter_State.with(s, { Busy: false, Problem: v })),
  view(p, s, send) {
    const l = p.Letter.Head;
    return h('section', { class: 'page letter' },
      h('p', { class: 'crumbs' }, app.link('Mailbox', { Folder: 'Inbox', Page: 1 }, 'Inbox')),
      h('h1', null, l.Subject === '' ? '(no subject)' : l.Subject),
      h('dl', { class: 'head' },
        h('dt', null, 'From'), h('dd', null, l.From === '' ? l.From_Display : `${l.From_Display} @${l.From}`),
        h('dt', null, 'To'), h('dd', null, l.To.join(', ')),
        h('dt', null, 'Sent'), h('dd', null, ago(l.Sent))),
      h('div', { class: 'text' }, ...paragraphs(p.Letter.Text)),
      s.Problem !== '' ? h('p', { class: 'problem', role: 'alert' }, s.Problem) : null,
      h('p', { class: 'actions' },
        l.From !== '' && l.From !== app.me.Name ? h('button', {
          on_click: () => {
            starting = { To: l.From, Subject: re(l.Subject), Text: '' };
            app.go(app.route('Compose'));
          },
        }, 'Reply') : null,
        h('button', {
          class: 'danger', disabled: s.Busy,
          on_click: () => {
            send('Start');
            app.act('/api/mail/delete', Which, Which.make({ Id: l.Id }))
              .then((r) => (r.Ok ? app.go(app.route('Mailbox', { Folder: 'Inbox', Page: 1 })) : send('Failed', r.Problem)));
          },
        }, 'Delete')));
  },
});

const To_Text = string_type('To_Text', { min: 1, max: 500 });
const Compose_Form = form('Compose_Form', {
  To: text_field(To_Text, { label: 'To', hint: 'Names, with commas between them.', autocomplete: 'off' }),
  Subject: text_field(Subject, { label: 'Subject', optional: true }),
  Text: text_field(Mail_Text, { label: 'The letter', multiline: true }),
});

/** The names in TEXT, or null if one is not a name. @param {string} text */
function names_in(text) {
  const names = text.split(',').map((n) => n.trim().toLowerCase().replace(/^@/, '')).filter((n) => n !== '');
  if (names.length === 0 || names.length > 20 || !names.every((n) => Name.valid(n))) return null;
  return Recipients.make(names);
}

const Compose_Page = form_page('Compose_Page', {
  form: Compose_Form,
  title: 'Write a letter',
  submit_label: 'Send',
  start: () => {
    let d = Compose_Form.empty();
    for (const [f, t] of Object.entries(starting)) if (t !== '') d = Compose_Form.edit(d, Compose_Form.Edit.make({ Field: f, Text: t }));
    starting = { To: '', Subject: '', Text: '' };
    return d;
  },
  act: async (v) => {
    const to = names_in(v.To);
    if (to === null) return { Ok: false, Problem: 'To: names of 3 to 20 small letters, digits or _, with commas between them (at most 20).' };
    return app.act('/api/mail/send', New_Letter, New_Letter.make({ To: to, Subject: v.Subject ?? '', Text: v.Text }));
  },
  after: () => app.go(app.route('Mailbox', { Folder: 'Sent', Page: 1 })),
});

export const mail_pages = {
  feature: 'Mail',
  routes: ['Mailbox', 'Letter', 'Compose'],
  /** @param {any} route */
  async load(route) {
    if (!app.me.Signed_In) return { ok: false, problem: 'Sign in first.' };
    if (route.Name === 'Compose') return { ok: true, component: Compose_Page, props: {} };
    if (route.Name === 'Letter') {
      const r = await app.get(`/api/mail/letter?id=${route.Params.Id}`, Letter);
      return r.ok ? { ok: true, component: Letter_Page, props: { Letter: r.value } } : r;
    }
    const { Folder, Page } = route.Params;
    const r = await app.get(`/api/mail/box?folder=${Folder}&page=${Page}`, Box);
    return r.ok ? { ok: true, component: Box_Page, props: { Box: r.value } } : r;
  },
};
