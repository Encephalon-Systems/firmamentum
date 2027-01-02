# Building a website with Firmamentum

This guide builds a small website step by step: a notice board with a shared
header, a live clock, notices read from the server, "posted 5 minutes ago"
times, and a form to post with. The finished site is in
[`examples/notice-board/`](../examples/notice-board/); every piece of code
below comes from it, and the browser tests drive it in Chromium, Firefox and
WebKit.

You need a browser, and Node 20 or later for the development server. Nothing
is installed from npm.

**If you want a site with accounts, comments, a forum, a social network or
mail, and no code to write**, start from [a template](../templates/) instead.
The templates are built from what this guide shows, so it is also how to
change one beyond its settings.

## Contents

1. [How a Firmamentum site is put together](#1-how-a-firmamentum-site-is-put-together)
2. [The page](#2-the-page)
3. [Types for your data](#3-types-for-your-data)
4. [A component](#4-a-component)
5. [Building the page with `h`](#5-building-the-page-with-h)
6. [Forms](#6-forms)
7. [Data from the server](#7-data-from-the-server)
8. [Time: clocks and "how long ago"](#8-time-clocks-and-how-long-ago)
9. [More than one page](#9-more-than-one-page)
   - [Keeping things between visits](#keeping-things-between-visits)
   - [Long lists](#long-lists)
10. [Style](#10-style)
11. [Running it while you work](#11-running-it-while-you-work)
12. [Testing](#12-testing)
    - [Accessibility checks](#accessibility-checks)
13. [Putting it on the web](#13-putting-it-on-the-web)
14. [When something goes wrong](#14-when-something-goes-wrong)
15. [Before you go live](#15-before-you-go-live)
16. [Quick reference](#16-quick-reference)

## 1. How a Firmamentum site is put together

A Firmamentum site is ordinary files: HTML pages, a CSS file, JavaScript
modules and the Firmamentum folder. There's no build step and no bundler. The
server only has to hand out files.

```
notice-board/
  index.html      the home page
  about.html      a second page, plain HTML
  style.css       all the look
  site.js         the header every page shares
  board.js        the notice board
  home.js         starts the home page's parts
  about.js        starts the about page's parts
  notices.json    the data (on a real site, your server's reply)
  firmamentum/    a copy of Firmamentum's src/ folder
```

Three ideas run through everything:

- **Your data has types.** A title is "a string of 1 to 80 characters", not
  just a string. Firmamentum checks every value against its type, and refuses
  one that doesn't fit with `Constraint_Error`.
- **A component's state changes only by messages.** A button doesn't change
  the page. It sends a message such as `Post`, the component's `update`
  function makes the new state from it, and Firmamentum redraws what changed.
- **The page is built from a tree, never from HTML text.** Text is always
  text, so nothing a visitor types can become a script.

## 2. The page

Each page is a plain HTML file. It loads its styles from a file and its
script as a **module** from a file. Nothing is written inline: no `<script>`
with code in it, no `style="…"`, no `onclick="…"`. The security policy in
[section 13](#13-putting-it-on-the-web) forbids them, and Firmamentum never
needs them.

```html
<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Notice board</title>
<link rel="stylesheet" href="style.css">
<script type="module" src="home.js"></script>
</head>
<body>
<div id="header"></div>
<main id="board"></main>
<footer>Built with Firmamentum.</footer>
</body>
</html>
```

Empty elements with an `id` mark where Firmamentum draws. A module script
runs after the page has been read, so those elements already exist when it
starts:

```js
// home.js
import { start_header } from './site.js';
import { start_board } from './board.js';

start_header(document.getElementById('header'), 'Home');
start_board(document.getElementById('board'));
```

If the page loads other people's scripts too (an analytics snippet, a
widget), lock the built-ins first, so none of them can replace
`Array.prototype.map` or plant a property on `Object.prototype` later.
Firmamentum's own checks never trust the built-ins, locked or not, but the
rest of your code does:

```js
// home.js
import { lock_builtins } from './firmamentum/index.js';
import { start_header } from './site.js';
import { start_board } from './board.js';

lock_builtins();
start_header(document.getElementById('header'), 'Home');
start_board(document.getElementById('board'));
```

After it, giving an object of your own a `toString`, a `name` or a
`constructor` (`thing.toString = …`, `error.name = …`) still works. Assigning
over another built-in method on an array, map or function of your own
(`list.at = …`) throws: use `Object.defineProperty`. Replacing a built-in
itself throws a `TypeError`.

Every module imports Firmamentum from the copy beside the pages,
`./firmamentum/index.js`. Keep every page at that level, or use one absolute
address everywhere (`/firmamentum/index.js`): two copies loaded from two
addresses don't recognise each other's types. (In this repository,
`examples/notice-board/firmamentum` is a link to `src/`.)

## 3. Types for your data

Start by saying what your data is. The notice board's types:

```js
import { record, list_type, string_type, enumeration, Natural, Time } from './firmamentum/index.js';

export const Title = string_type('Title', { min: 1, max: 80 });
export const Body = string_type('Body', { min: 1, max: 500 });
export const Notice = record('Notice', { Id: Natural, Title, Body, Posted: Time });
export const Notices = list_type('Notices', Notice, { max: 200 });
```

What you can declare:

| Kind | Example | Values |
|---|---|---|
| whole numbers | `range('Percent', 0, 100)`, `Natural`, `Positive`, `Integer` | plain numbers, checked |
| decimals | `real('Unit', 0, 1)`, `Float` | finite numbers only: never NaN or infinity |
| text | `string_type('Title', { min: 1, max: 80, pattern: /[A-Z].*/ })` | strings; lengths counted in characters |
| a fixed set | `enumeration('Status', ['Loading', 'Ready', 'Failed'])` | the strings `'Loading'`, … |
| true/false | `Boolean` | `true`, `false` |
| a point in time | `Time` | made by `clock()`, `time_of_iso('2026-12-31T12:00:00Z')`, … |
| a length of time | `Duration`, `seconds(5)`, `minutes(2)`, `days(1)` | whole milliseconds |
| a record | `record('Notice', { Id: Natural, Title })` | frozen objects with exactly those fields |
| a list | `list_type('Notices', Notice, { max: 200 })` | frozen arrays, every element checked |
| a narrower type | `subtype('Even', Integer, (v) => v % 2 === 0)` | values that also pass the test |

Records and lists are **frozen**: they never change. You make a changed copy
instead:

```js
const n = Notice.make({ Id: 1, Title: 'Hello', Body: 'First notice', Posted: clock() });
const renamed = Notice.with(n, { Title: 'Hello again' });   // n is unchanged
const longer = Notices.append(Notices.empty, n);
```

Give every list a `max`, and every string type a `max`. A limit you choose
is better than one an attacker chooses for you.

## 4. A component

A component is one part of a page that can change. It declares:

- `props`: what it's given (a record type);
- `state`: what it keeps (a record type);
- `init`: its first state;
- `messages`: every change it can make, each with the type of what it
  carries (`null` for nothing);
- `update`: how each message changes the state;
- `view`: what the state looks like.

A component can also have `every`, for timers ([section 8](#8-time-clocks-and-how-long-ago)).

```js
const State = record('Board_State', {
  Status, Notices, Now: Time, Draft_Title: Typed, Draft_Body: Typed, Problem: Message,
});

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
      case 'Loaded': return State.with(state, { Status: 'Ready', Notices: payload, Now: clock() });
      case 'Failed': return State.with(state, { Status: 'Failed', Problem: payload });
      case 'Tick': return State.with(state, { Now: payload });
      case 'Edit_Title': return State.with(state, { Draft_Title: payload });
      case 'Edit_Body': return State.with(state, { Draft_Body: payload });
      case 'Post': return post(state);
    }
  },
  view: (props, state, send) => h('section', { class: 'board' }, /* … */),
});
```

**The rules Firmamentum keeps for you:**

- **A message must be declared, and what it carries must fit its type.**
  `send('Psot')`, or `send('Edit_Title', 42)`, is refused.
- **`update` must return a value of the state type.** Build the new state
  with `State.with(...)` or `State.make(...)`. A plain object `{ ... }` is
  refused, even one with the right fields.
- **All or nothing.** After a message, Firmamentum checks the new state and
  computes every view it affects before it touches the page. If anything
  fails (a check, an exception in `update`, a bad link in the view), the
  state and the page stay exactly as they were, and the error goes to
  `on_error` ([section 14](#14-when-something-goes-wrong)).
- **`view` must not send messages.** It only describes the page.
- **A loop of messages is stopped.** More than 10,000 messages following
  from one is treated as a loop. The rest are dropped and the error reported.

`mount` shows a component in an element and returns a handle:

```js
const board = mount(Board, {}, element);
board.send('Loaded', notices);   // a message from outside the page
board.set_props({ ... });        // new props
board.unmount();                 // take it off the page; its timers stop
```

## 5. Building the page with `h`

`h(tag, attributes, ...children)` makes one element:

```js
h('article', null,
  h('h2', null, n.Title),
  h('p', null, n.Body),
  h('p', { class: 'posted' }, 'Posted ', h('time', { datetime: iso(n.Posted) }, ago)))
```

- **Children** are elements, strings and numbers. A list of children is
  flattened, and `null` or `false` leaves a part out. So
  `cond ? h(...) : null` shows something only sometimes. `undefined` is
  refused, because it's usually a mistake.
- **Attributes** are strings, numbers or booleans. `true` writes the
  attribute and `false` leaves it out, as in
  `'aria-current': here ? 'page' : false`. An `aria-` attribute's `true` is
  written `"true"`; where "no" must be said too, give the word:
  `'aria-pressed': on ? 'true' : 'false'`.
- **Events** are `on_` and the event's name: `on_click`, `on_input`,
  `on_submit`, `on_keydown`, …. Each handler receives the browser's event.
- **Keys** name items in a list, so that reordering moves the same elements
  instead of redrawing them: `h('li', { key: n.Id }, ...)`. Either every
  item in a list has a key or none does, and no key may be used twice.
- **Components** are placed the same way: `h(Header, { Current: 'Home' })`.

**What you can't write, and why:**

- **`script`, `iframe`, `object`, `embed`, `style` and `template` don't
  exist.** Every tag is on an allowlist in `src/ui.js`.
- **There's no `innerHTML` and no HTML text.** Text is always text: a
  visitor who types `<script>` sees exactly that.
- **`onclick="…"` and `style="…"` don't exist.** Use `on_click` with a
  function, and CSS classes.
- **Addresses are checked.** `href`, `src` and `cite` accept only http,
  https, mailto and addresses relative to the page. A picture's `src` may
  also be a data: PNG, GIF, JPEG or WebP. `javascript:` is refused however
  it's disguised (`java&#x9;script:`, `JaVaScRiPt:`, a tab in the middle, …).
  For an address a visitor gave you, `url_or_nothing(address)` gives `''`
  for a bad one, so the page still draws.
- **`target="_blank"`** gets `rel="noopener noreferrer"` added, so the new
  tab can't control yours.
- **A `button` is `type="button"`** unless you say otherwise, so it never
  submits a form by surprise.

## 6. Forms

A form has two kinds of value: **what was typed**, which can be anything,
and **what's valid**, which is checked. `form` keeps them apart for you. It
holds the typing as a draft, reads the draft against your types only when
the visitor submits, and draws every field with its label, hint and
message.

```js
import { form, text_field, number_field, choice_field, checkbox_field } from './firmamentum/index.js';

const Join = form('Join', {
  Name:  text_field(Name, { label: 'Your name', autocomplete: 'name' }),
  Email: text_field(Email, { label: 'E-mail', input: 'email', says: 'Give an e-mail address' }),
  Age:   number_field(Age, { label: 'Age', optional: true, hint: 'From 13' }),
  Plan:  choice_field(Plan, { label: 'Plan', labels: { Paid: 'Paid (£2 a month)' } }),
  Agree: checkbox_field({ label: 'I agree to the rules', required: true }),
});
```

The component keeps the draft in its state and sends three messages:

```js
const State = record('Join_State', { Draft: Join.Draft });

export const Join_Page = component('Join_Page', {
  props: None, state: State,
  init: () => State.make({ Draft: Join.empty() }),
  messages: { Edit: Join.Edit, Invalid: null, Submit: Join.Value },
  update(state, name, value) {
    if (name === 'Edit') return State.with(state, { Draft: Join.edit(state.Draft, value) });
    if (name === 'Invalid') return State.with(state, { Draft: Join.tried(state.Draft) });
    save_member(value);   // a Join.Value: every field checked
    return State.make({ Draft: Join.empty() });
  },
  view: (_props, state, send) => Join.view(state.Draft, {
    edit: (e) => send('Edit', e), invalid: () => send('Invalid'), submit: (v) => send('Submit', v),
  }, { submit_label: 'Join' }),
});
```

- **Nothing is sent until every field passes.** The first Submit with a
  mistake marks the draft as tried. From then on each field shows what's
  wrong with it ("Your name: it is needed", "Age: is not a whole number").
- **Each field is labelled, and its hint and message are tied to it**
  (`aria-describedby`, `aria-invalid`, `role="alert"`), so screen readers
  read them.
- **The browser never sends the form itself.** It has `novalidate`, and
  Submit is handled in the page.
- **`says`** replaces the message with your own words. **`optional`** lets a
  field be empty (its value is then `null`).
- **`busy: true`** in the view's options disables Submit while a request is
  on its way.


## 7. Data from the server

**Never trust what arrives.** A server's reply might be broken, out of date,
or not from your server at all. `fetcher` makes requests only to the
addresses you allow. It checks the reply's status, kind and size, then reads
it into your type all the way down. It never throws: every request gives
either `{ ok: true, value }` or `{ ok: false, error }`.

```js
import { fetcher } from './firmamentum/index.js';

const api = fetcher({ allow: ['https://example.org/api/'] });

export async function start_board(element) {
  const board = mount(Board, {}, element);
  const reply = await api.get('/api/notices', Notices);
  if (reply.ok) board.send('Loaded', reply.value);
  else board.send('Failed', 'The notices could not be read. Try again later.');
  return board;
}

// Sending: the value is checked against its type before it goes.
const sent = await api.send('POST', '/api/notices', Notice, notice, Notice);
```

- **`allow`** lists what may be fetched. An origin, or an address ending in
  `/`, allows everything under it. Any other address allows only itself.
  Addresses with a user name, and escaped dots or slashes (`..%2F`), are
  refused.
- **A reply is refused** if it is redirected, isn't JSON, is larger than
  `max_bytes` (1 MB by default) or takes longer than `timeout_ms` (10 s).
  The error says which: its `Kind` is `Refused`, `Timed_Out`, `Too_Large`,
  `Network`, `Status`, `Not_Json` or `Wrong_Shape`.
- **To send and not read the answer**, give `null` as the reply's type: any
  success is `{ ok: true, value: null }`, whatever it holds.
- **Cookies are not sent** unless you say `credentials: 'same-origin'` or
  `'include'`.
- **Field names must match exactly.** A field the type doesn't have (even
  `__proto__`) is refused, and so is a missing one.
- **A `Time` may arrive as ISO 8601 text with its zone**:
  `"2026-12-31T09:00:00Z"`. Text without a zone, or a date that doesn't
  exist (`2026-02-30`), is refused, never guessed.
- **Show the visitor a plain message** and keep the details for the console.

`from_json(type, data)` and `to_json(type, value)` are there for data that
arrives by other routes.


## 8. Time: clocks and "how long ago"

A `Time` is a point in time. A `Duration` is a length of time in
milliseconds. They're different types, so they can't be confused:

```js
const now = clock();                       // a Time
const later = add(now, minutes(5));        // Time + Duration -> Time
const gap = difference(later, now);        // Time - Time -> Duration (300000)
add(now, now);                             // refused: Time + Time means nothing
```

**A timer belongs to a component.** Declare it with `every`. Firmamentum
starts it when the component appears on the page and always stops it when
the component goes, so a timer can't outlive its part of the page. A timed
message carries the time:

```js
export const Header = component('Header', {
  props: record('Header_Props', { Current: Page }),
  state: record('Header_State', { Now: Time }),
  init: () => Header.state.make({ Now: clock() }),
  messages: { Tick: Time },
  every: { Tick: 1000 },                    // each second
  update: (state, _name, now) => Header.state.with(state, { Now: now }),
  view: (props, state) => h('header', null, /* … */, h('time', null, format_time(state.Now))),
});
```

**Formatting** uses the visitor's own language and time zone, unless you say
otherwise:

```js
format_time(t)                                         // "12:52:33 AM"
format_time(t, { date: 'long' })                       // "December 31, 2026"
format_time(t, { date: 'short', time: 'short', locale: 'en-GB', zone: 'Europe/London' })
format_ago(posted, now)                                // "5 minutes ago", "yesterday", "in 2 days"
format_ago(posted, now, { locale: 'fr' })              // "il y a 5 minutes"
```

A bad language tag or time zone is refused, rather than showing "Invalid
Date".

**The visitor's clock may be wrong.** A notice the server stamped a minute
ago can look like it's from the future on a computer whose clock is slow.
Say "now" for those:

```js
function posted_ago(posted, now) {
  return earlier(now, posted) ? format_ago(now, now) : format_ago(posted, now);
}
```

"Ago" times only move when the component is redrawn, so the board ticks once
a minute (`every: { Tick: 60_000 }`). A clock showing seconds ticks each
second. Tick no faster than the page needs.

## 9. More than one page

**Separate HTML files** are the simplest way. Links between them are
ordinary links, and each page starts only the components it needs. Content
that doesn't change can be plain HTML.

**For a single page that changes its address**, list the routes:

```js
import { routes, follow } from './firmamentum/index.js';

const Site = routes('Site', {
  Home: '/',
  Post: { path: '/posts/:Id', params: { Id: Positive } },
  Tag:  { path: '/tags/:Word', params: { Word: Tag_Word } },
});

const router = follow(Site, (route) => app.set_props({ Route: route }));
router.link(Site.route('Post', { Id: 7 }), {}, 'Read the post');   // an <a> that changes the page in place
router.go(Site.route('Home'));
```

- **A route is a value.** `Site.match('/posts/7')` gives `Post` with
  `Id => 7`. An address that fits no route, or whose parameters don't fit
  their types (`/posts/0`, `/posts/x`), is `Not_Found`, which you show as a
  "not found" page.
- **Links are made from routes**, so they can't point at a page that doesn't
  exist. A modified click (Ctrl, a middle click) still opens a new tab.
- **Text in an address** can't be empty, `.` or `..`: a browser takes those as
  steps, not names, so a route made with one is refused.
- **`{ hash: true }`** keeps the route after a `#`, for a site of plain files
  with no server rules.

## Keeping things between visits

`saved` keeps a value in the browser's local storage, and reads it back
checked:

```js
const settings = saved('my-site.settings', Settings, { version: 2 });
settings.save(value);                 // { ok: true } or { ok: false, why: 'Full' | 'Unavailable' }
const back = settings.load();         // { ok: true, value } or { ok: false, why }
if (!back.ok) use_defaults();         // Missing, Stale (an older version), Damaged ...
```

What is stored is the visitor's to change. A value that doesn't fit the type
comes back as `Damaged`, never as a value. Raise `version` when the type
changes, and older saves come back as `Stale`.

## Long lists

A list of thousands of rows is drawn a window at a time. Only the rows in
view are on the page, and spacers stand in for the rest:

```js
view: (_p, state, send) => scrolling_rows({
  count: state.Notices.length, row_height: 48, height: 480, scroll: state.Scroll,
  on_scroll: (top) => send('Scrolled', top),
  row: (i) => h('li', { key: state.Notices[i].Id }, state.Notices[i].Title),
  attributes: { class: 'notices' },
})
```

Give the box the same `height` in CSS, with `overflow: auto`, and every row
the same height. `visible_rows` works out the window alone, for a layout of
your own.


## 10. Style

All of the look goes in CSS files, by class. Firmamentum writes no `style`
attributes, and the policy refuses inline styles. Attributes are good hooks
for state, so you need no extra classes for them:

```css
.site-header nav a[aria-current="page"] { text-decoration: underline; }
.post [aria-invalid="true"] { border-color: var(--bad); }
```

## 11. Running it while you work

```sh
node tools/serve.mjs examples/notice-board
```

This serves the site at <http://127.0.0.1:8000/> (and Firmamentum at
`/firmamentum/`, for a site that has no copy of its own), with the same
strict policy a real site should have. A
mistake the policy would catch in public is caught here first. It answers
only this computer. Don't use it as a public server.

Pages must come from a server, even on your own computer. Browsers don't run
modules from `file://` addresses.

## 12. Testing

`update` is an ordinary function, so most of a component can be tested
without a browser:

```js
const s0 = Board.init({});
const s1 = Board.update(s0, 'Edit_Title', 'Lost keys');
assert.equal(Board.update(s1, 'Post', undefined).Problem, 'A notice needs some text.');
```

**`firmamentum/testing`** draws a component on a stand-in page in Node and
lets a test use it as a visitor would:

```js
import { render } from 'firmamentum/testing';   // or './firmamentum/testing.js'

const page = render(Join_Page, {}, { now: 0 });
page.type(page.by_label('Your name'), 'Ann');
page.tick(page.by_label('I agree to the rules'));
page.click(page.by_text('Join'));             // a submit button submits its form
assert.equal(page.find_all('.field-error').length, 1);
page.advance(60_000);                          // time moves only when told
```

It finds elements with `find(selector)`, `find_all`, `by_label` and
`by_text`. It acts with `click`, `type`, `tick`, `choose`, `submit` and
`scroll`, and reads with `text_of`, `html` and `state`. Errors are kept in
`page.errors`.

**Real browsers.** `tests/browser/` drives Firmamentum and the example in
Chromium, Firefox and WebKit under the strict policy:
`npm run test:browser`.

## Accessibility checks

Every view is checked as it is drawn, and a view that breaks a rule is
refused, as a type error is:

- a picture needs `alt`;
- a button, or a link with an `href`, needs a name (text, an `aria-label`,
  a picture's `alt`);
- a field needs a label: one around it, one whose `for` names its `id`, or
  an `aria-label`;
- headings may not skip a level going down (`h2` to `h4`);
- no `id` is used twice;
- no `id` or `name` may shadow what the page itself uses
  (`<img name="createElement">`, `<input name="submit">`).

These catch what can be seen in the page's structure. Colour contrast,
keyboard order and how a screen reader actually sounds still need a person
to check.


## 13. Putting it on the web

1. **Copy the files:** the site's folder, and Firmamentum's `src/` folder as
   `firmamentum/` beside the pages (a copy, not a link).
2. **Serve them over HTTPS.**
3. **Send these headers with every reply.** They are what really protects
   the site: JavaScript can't stop other code on a page, but the browser can.

```
Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Cross-Origin-Opener-Policy: same-origin
Permissions-Policy: camera=(), microphone=(), geolocation=()
```

What the policy does:

- **Scripts, styles, pictures and data only from your own site.**
- **Nothing inline, and no `eval`.**
- **`require-trusted-types-for 'script'` with `trusted-types 'none'`**: the
  browser refuses HTML text anywhere on the page, whoever writes it.
  Firmamentum never writes any, which the browser tests check.
- **No other site may show yours in a frame.**

If your pages fetch from another server (an API on its own address), add
that address to `connect-src`, and nothing more.

**nginx:**

```nginx
add_header Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'" always;
add_header X-Content-Type-Options "nosniff" always;
add_header Referrer-Policy "no-referrer" always;
add_header Cross-Origin-Opener-Policy "same-origin" always;
```

**Apache** (`.htaccess` or the site's configuration, with `mod_headers`):

```apache
Header always set Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"
Header always set X-Content-Type-Options "nosniff"
Header always set Referrer-Policy "no-referrer"
Header always set Cross-Origin-Opener-Policy "same-origin"
```

**Caddy:**

```
header {
  Content-Security-Policy "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'"
  X-Content-Type-Options "nosniff"
  Referrer-Policy "no-referrer"
  Cross-Origin-Opener-Policy "same-origin"
}
```

**Hosts with a `_headers` file** (Netlify, Cloudflare Pages):

```
/*
  Content-Security-Policy: default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'
  X-Content-Type-Options: nosniff
  Referrer-Policy: no-referrer
  Cross-Origin-Opener-Policy: same-origin
```

**If your host can't send headers** (GitHub Pages, for one), put the policy
in each page's `<head>`, before any script:

```html
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; require-trusted-types-for 'script'; trusted-types 'none'">
```

This is weaker. Browsers ignore `frame-ancestors` in a `<meta>`, so other
sites can show yours in a frame, and the other headers can't be set at all.
Prefer a host that sends headers.

**Check it took effect:** open the site, then the browser's developer tools.
The network tab should show the headers, and the console should report no
policy violations.

## 14. When something goes wrong

Firmamentum names its errors as Ada does:

| Error | Meaning | Usually |
|---|---|---|
| `Constraint_Error` | a value outside its type | bad input, a bad server reply, an unsafe link: refuse it, tell the visitor |
| `Assertion_Error` | a contract that doesn't hold | a bug in your code |
| `Program_Error` | Firmamentum used wrongly | a bug in your code: an unknown tag or message, a send from a view, … |

The message says where: `Posts[3].Title: Title: longer than 80 characters`.

An error from a message, a handler or a timer goes to `on_error`, and
changes nothing. By default it's reported to the browser's console. Give your
own to show the visitor something, or to send it to your server:

```js
mount(Board, {}, element, { on_error: (e) => console.error('board:', e) });
```

## 15. Before you go live

- [ ] Every string type, and every list, has a `max`.
- [ ] Everything from outside (a server's reply, the address bar, local
      storage) goes through `from_json` or a type's `check` before it's
      used.
- [ ] Addresses visitors give you go through `url_or_nothing`.
- [ ] Forms are made with `form`, and requests with a `fetcher` whose
      `allow` lists only your own addresses.
- [ ] What is kept between visits goes through `saved`, with a `version`.
- [ ] Nothing is inline: no `<script>` with code in it, no `style=`, no
      `on…=` in the HTML files.
- [ ] Firmamentum is loaded from one address on every page.
- [ ] The site is served over HTTPS with the headers in
      [section 13](#13-putting-it-on-the-web), and the browser's console
      shows no policy violations.
- [ ] Timers tick no faster than the page needs.
- [ ] If any script not your own is on the page, the first module calls
      `lock_builtins()`.

## 16. Quick reference

```js
// Types
range(name, first, last)   modular(name, modulus)   enumeration(name, literals)
real(name, first, last)    string_type(name, { min, max, pattern })
subtype(name, base, test)  record(name, fields, { invariant })
list_type(name, element, { max })   array_type(name, index, element)
Integer  Natural  Positive  Float  Boolean  String_Type

// Values
T.check(v)  T.valid(v)  T.image(v)
R.make({ ... })  R.with(r, { ... })  R.equal(a, b)
L.make([...])  L.append(l, ...)  L.remove_at(l, i)  L.replace_at(l, i, v)  L.empty
from_json(type, data)

// Time
clock()  time_of(ms)  time_of_iso(text)  time_of_date(date)  iso(t)
add(t, d)  subtract(t, d)  difference(a, b)  earlier(a, b)
seconds(n)  minutes(n)  hours(n)  days(n)
format_time(t, { date, time, locale, zone })  format_ago(t, now, { locale })

// Contracts
contract(name, { pre, old, post }, body)  assert(condition, message)  set_contracts(on)

// Forms
form(name, fields) -> { Value, Draft, Edit, empty, edit, tried, read, view }
text_field(type, opts)  number_field(type, opts)  date_field(opts)  choice_field(enum, opts)  checkbox_field(opts)

// Outside the page
fetcher({ allow, timeout_ms, max_bytes, credentials }) -> { get(url, type), send(method, url, type, value, reply_type), allows }
saved(key, type, { version }) -> { load, save, forget }
routes(name, table) -> { Route, match, route, href }   follow(site, on_route, { hash }) -> { go, link, current, stop }
visible_rows({ count, row_height, height, scroll })   scrolling_rows({ ..., row, on_scroll, tag })
to_json(type, value)

// Pages
h(tag, attributes, ...children)   h(Component, props)
component(name, { props, state, init, messages, update, view, every })
mount(Component, props, element, { on_error, timers })
  -> { send, set_props, unmount, state }
safe_url(address, picture)  url_or_nothing(address, picture)

// The page's built-ins
lock_builtins()  builtins_locked()
```
