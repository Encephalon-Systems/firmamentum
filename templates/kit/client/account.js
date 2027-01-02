// @ts-check
// Signing in, joining, and one's own account.

import { component, h, record, form, text_field, checkbox_field, string_type } from '../firmamentum/index.js';
import {
  Name, Chosen_Display, Password, Sign_Up, Sign_In, New_Password, New_Display, Confirm, New_About, Nothing, Profile, Stop_Account, Allow_Account,
} from '../shared/types.js';
import { app } from './shell.js';
import { form_page } from './parts.js';

const Typed = string_type('Typed_Secret', { min: 1, max: 200 });

const Sign_In_Form = form('Sign_In_Form', {
  Name: text_field(string_type('Typed_Sign_In_Name', { min: 1, max: 20 }), { label: 'Name', autocomplete: 'username' }),
  Password: text_field(Typed, { label: 'Password', input: 'password', autocomplete: 'current-password' }),
});

const Sign_Up_Form = form('Sign_Up_Form', {
  Name: text_field(Name, { label: 'Name', autocomplete: 'username', hint: '3 to 20 small letters, digits or _. You sign in with it.',
    says: 'Name: 3 to 20 small letters, digits or _' }),
  Display: text_field(Chosen_Display, { label: 'Name to show', autocomplete: 'nickname', hint: 'What others see. You can change it.',
    says: 'Name to show: 1 to 40 characters, not only spaces' }),
  Password: text_field(Password, { label: 'Password', input: 'password', autocomplete: 'new-password', hint: 'At least 10 characters.',
    says: 'Password: at least 10 characters' }),
});

const Signed_In_Page = form_page('Sign_In_Page', {
  form: Sign_In_Form,
  title: 'Sign in',
  submit_label: 'Sign in',
  act: (v) => app.act('/api/account/login', Sign_In, Sign_In.make({ Name: v.Name.trim().toLowerCase(), Password: v.Password })),
  after: async () => {
    await app.refresh_me();
    app.go(app.route('Home'));
  },
  below: () => (app.site.Open_Sign_Up ? h('p', null, 'New here? ', app.link('Sign_Up', null, 'Join')) : null),
});

const Join_Page = form_page('Join_Page', {
  form: Sign_Up_Form,
  title: 'Join',
  submit_label: 'Join',
  act: (v) => app.act('/api/account/signup', Sign_Up, Sign_Up.make({ ...v })),
  after: async () => {
    await app.refresh_me();
    app.go(app.route('Home'));
  },
  below: () => h('p', null, 'Already have an account? ', app.link('Sign_In', null, 'Sign in')),
});

const Display_Form = form('Display_Form', { Display: text_field(Chosen_Display, { label: 'Name to show', says: 'Name to show: 1 to 40 characters, not only spaces' }) });
const Display_Page = form_page('Display_Part', {
  form: Display_Form,
  title: 'The name others see',
  heading: 'h2',
  submit_label: 'Save the name',
  start: () => Display_Form.edit(Display_Form.empty(), Display_Form.Edit.make({ Field: 'Display', Text: app.me.Display })),
  act: (v) => app.act('/api/account/display', New_Display, New_Display.make({ ...v })),
  after: () => app.refresh_me(true),
  keeps: true,
});

const About_Form = form('About_Form', { About: text_field(New_About.field_type('About'), { label: 'About you', multiline: true, optional: true, hint: 'At most 300 characters. Shown on your profile.' }) });
const Account_Props = record('Account_Props', { About: New_About.field_type('About') });
const About_Page = form_page('About_Part', {
  props: Account_Props,
  form: About_Form,
  // What it says now: an empty box, saved, would take it away.
  start: (/** @type {any} */ p) => (p.About === '' ? About_Form.empty() : About_Form.edit(About_Form.empty(), About_Form.Edit.make({ Field: 'About', Text: p.About }))),
  title: 'About you',
  heading: 'h2',
  submit_label: 'Save',
  act: (v) => app.act('/api/social/about', New_About, New_About.make({ About: v.About ?? '' })),
  after: () => app.reload(),
  keeps: true,
});

const Password_Page = form_page('Password_Part', {
  form: form('Password_Form', {
    Old: text_field(Typed, { label: 'Present password', input: 'password', autocomplete: 'current-password' }),
    New: text_field(Password, { label: 'New password', input: 'password', autocomplete: 'new-password', hint: 'At least 10 characters. Every other browser is signed out.',
      says: 'New password: at least 10 characters' }),
  }),
  title: 'Change the password',
  heading: 'h2',
  submit_label: 'Change the password',
  act: (v) => app.act('/api/account/password', New_Password, New_Password.make({ ...v })),
  after: () => app.reload(),
});

const Delete_Page = form_page('Delete_Part', {
  form: form('Delete_Form', { Password: text_field(Typed, { label: 'Password', input: 'password', autocomplete: 'current-password' }) }),
  title: 'Delete the account',
  heading: 'h2',
  intro: () => h('p', null, 'This cannot be undone. What you wrote is taken down with it.'),
  submit_label: 'Delete my account',
  act: (v) => app.act('/api/account/delete', Confirm, Confirm.make({ ...v })),
  after: async () => {
    await app.refresh_me();
    app.go(app.route('Home'));
  },
});

const Stop_Form = form('Stop_Form', {
  Name: text_field(Name, { label: 'Account to stop', autocomplete: 'off', hint: 'The name after the @. It is signed out, and cannot sign in.', says: 'Account to stop: 3 to 20 small letters, digits or _, without the @' }),
  Take_Down: checkbox_field({ label: 'Also take down everything it wrote', hint: 'This cannot be undone.' }),
});
const Stop_Page = form_page('Stop_Part', {
  form: Stop_Form,
  title: 'Stop an account',
  heading: 'h2',
  submit_label: 'Stop the account',
  act: (v) => app.act('/api/account/stop', Stop_Account, Stop_Account.make({ ...v })),
  after: () => '',
});

const Allow_Page = form_page('Allow_Part', {
  form: form('Allow_Form', { Name: text_field(Name, { label: 'Account to let back in', autocomplete: 'off', says: 'Account to let back in: 3 to 20 small letters, digits or _, without the @' }) }),
  title: 'Let an account back in',
  heading: 'h2',
  submit_label: 'Let it back in',
  act: (v) => app.act('/api/account/allow', Allow_Account, Allow_Account.make({ ...v })),
  after: () => '',
});

const Account_Page = component('Account_Page', {
  props: Account_Props,
  state: Nothing,
  init: () => Nothing.make({}),
  messages: {},
  update: (s) => s,
  view: (p) => h('section', { class: 'page account-page' },
    h('h1', null, 'Your account'),
    h('p', null, `Signed in as ${app.me.Name}.`),
    h(Display_Page, {}),
    app.site.Features.includes('Social') ? h(About_Page, p) : null,
    h(Password_Page, {}),
    app.me.Admin ? h(Stop_Page, {}) : null,
    app.me.Admin ? h(Allow_Page, {}) : null,
    h(Delete_Page, {})),
});

export const account_pages = {
  routes: ['Sign_In', 'Sign_Up', 'Account'],
  /** @param {any} route */
  async load(route) {
    if (route.Name === 'Account') {
      if (!app.me.Signed_In) return { ok: false, problem: 'Sign in first.' };
      if (!app.site.Features.includes('Social')) return { ok: true, component: Account_Page, props: { About: '' } };
      const mine = await app.get(`/api/social/profile?name=${app.me.Name}`, Profile);
      return mine.ok ? { ok: true, component: Account_Page, props: { About: mine.value.About } } : mine;
    }
    if (route.Name === 'Sign_Up' && !app.site.Open_Sign_Up) return { ok: false, problem: 'This site is not taking new accounts.' };
    return { ok: true, component: route.Name === 'Sign_In' ? Signed_In_Page : Join_Page, props: {} };
  },
};

