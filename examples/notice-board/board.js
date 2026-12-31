// The notice board: notices read from the server, each with how long ago
// it was posted, and a form to post one.
import {
  h, component, record, list_type, string_type, enumeration, Natural, Time,
  from_json, format_ago, clock, iso, earlier, mount,
} from './firmamentum/index.js';

// ------------------------------------------------------------- the data

export const Title = string_type('Title', { min: 1, max: 80 });
export const Body = string_type('Body', { min: 1, max: 500 });
export const Notice = record('Notice', { Id: Natural, Title, Body, Posted: Time });
export const Notices = list_type('Notices', Notice, { max: 200 });

// What is typed into the form: anything, up to a length, checked only when
// it is posted (so the reader can type freely and be told what is wrong).
const Typed = string_type('Typed', { max: 2000 });
const Message = string_type('Message', { max: 200 });
const Status = enumeration('Status', ['Loading', 'Ready', 'Failed']);

const State = record('Board_State', {
  Status,
  Notices,
  Now: Time,
  Draft_Title: Typed,
  Draft_Body: Typed,
  Problem: Message,   //  "" when there is none
});

// ------------------------------------------------------------ the board

export const Board = component('Board', {
  props: record('Board_Props', {}),
  state: State,
  init: () => State.make({
    Status: 'Loading', Notices: Notices.empty, Now: clock(), Draft_Title: '', Draft_Body: '', Problem: '',
  }),
  messages: {
    Loaded: Notices,       // the notices, read and checked
    Failed: Message,       // they could not be read
    Tick: Time,            // a minute passed: "ago" moves on
    Edit_Title: Typed,
    Edit_Body: Typed,
    Post: null,
  },
  every: { Tick: 60_000 },
  update(state, name, payload) {
    switch (name) {
      case 'Loaded':
        return State.with(state, { Status: 'Ready', Notices: payload, Now: clock() });
      case 'Failed':
        return State.with(state, { Status: 'Failed', Problem: payload });
      case 'Tick':
        return State.with(state, { Now: payload });
      case 'Edit_Title':
        return State.with(state, { Draft_Title: payload });
      case 'Edit_Body':
        return State.with(state, { Draft_Body: payload });
      case 'Post':
        return post(state);
      default:
        throw new Error(`no message ${name}`);   // never: messages are declared
    }
  },
  view: (_props, state, send) =>
    h('section', { class: 'board' },
      h('h1', null, 'Notices'),
      state.Status === 'Loading' ? h('p', { class: 'status' }, 'Loading the notices…') : null,
      state.Status === 'Failed' ? h('p', { class: 'status problem', role: 'alert' }, state.Problem) : null,
      h('ol', { class: 'notices' },
        [...state.Notices].reverse().map((n) =>
          h('li', { key: n.Id },
            h('article', null,
              h('h2', null, n.Title),
              h('p', null, n.Body),
              h('p', { class: 'posted' }, 'Posted ',
                h('time', { datetime: iso(n.Posted) }, posted_ago(n.Posted, state.Now))))))),
      post_form(state, send)),
});

/**
 * How long ago Posted was. The reader's clock may be behind the server's,
 * so a notice from "the future" was posted just now.
 */
function posted_ago(posted, now) {
  return earlier(now, posted) ? format_ago(now, now) : format_ago(posted, now);
}

/** The new notice, or the reason there is none. */
function post(state) {
  const title = state.Draft_Title.trim();
  const body = state.Draft_Body.trim();
  if (!Title.valid(title)) {
    return State.with(state, { Problem: title === '' ? 'A notice needs a title.' : 'A title is at most 80 characters.' });
  }
  if (!Body.valid(body)) {
    return State.with(state, { Problem: body === '' ? 'A notice needs some text.' : 'A notice is at most 500 characters.' });
  }
  if (state.Notices.length >= Notices.max) {
    return State.with(state, { Problem: 'The board is full.' });
  }
  const id = state.Notices.reduce((most, n) => Math.max(most, n.Id), -1) + 1;
  const now = clock();
  const notice = Notice.make({ Id: id, Title: title, Body: body, Posted: now });
  return State.with(state, {
    Notices: Notices.append(state.Notices, notice), Now: now, Draft_Title: '', Draft_Body: '', Problem: '',
  });
}

function post_form(state, send) {
  const problem = state.Status !== 'Failed' && state.Problem !== '';
  return h('form', { class: 'post', on_submit: (e) => { e.preventDefault(); send('Post'); } },
    h('h2', null, 'Post a notice'),
    h('label', { for: 'notice-title' }, 'Title'),
    h('input', {
      id: 'notice-title', name: 'title', value: state.Draft_Title, maxlength: 80, autocomplete: 'off',
      'aria-invalid': problem && state.Problem.includes('title') ? 'true' : false,
      on_input: (e) => send('Edit_Title', e.target.value.slice(0, 2000)),
    }),
    h('label', { for: 'notice-body' }, 'Text'),
    h('textarea', {
      id: 'notice-body', name: 'body', value: state.Draft_Body, rows: 4, maxlength: 500,
      on_input: (e) => send('Edit_Body', e.target.value.slice(0, 2000)),
    }),
    problem ? h('p', { class: 'problem', role: 'alert' }, state.Problem) : null,
    h('button', { type: 'submit' }, 'Post'));
}

/**
 * Show the board in Element and read the notices from Url. A reply that
 * is not a list of notices is refused whole, and the reader told.
 */
export function start_board(element, url = 'notices.json') {
  const board = mount(Board, {}, element);
  fetch(url, { headers: { Accept: 'application/json' } })
    .then((reply) => {
      if (!reply.ok) throw new Error(`the server answered ${reply.status}`);
      return reply.json();
    })
    .then((data) => board.send('Loaded', from_json(Notices, data)))
    .catch((e) => {
      console.error(e);
      board.send('Failed', 'The notices could not be read. Try again later.');
    });
  return board;
}
