# Firmamentum

Ada's discipline for plain JavaScript, with no dependencies. The name is
Latin for "support, strength".

Two parts: the reliability library (types, records, lists, time, contracts)
and a user interface built on it (`h`, `component`, `mount`).

Beyond the basics it has forms that check every field before anything is
sent (`form`), requests only to the addresses you allow, read into your
types (`fetcher`), routes for a page that changes its address (`routes`,
`follow`), values kept between visits and read back checked (`saved`), lists
of any length drawn a window at a time (`scrolling_rows`), accessibility
rules checked in every view, and a helper for testing pages in Node
(`firmamentum/testing`).

**To have a site without writing any JavaScript, start from
[a template](templates/)**: accounts, comments like Disqus, a forum, a social
network or mail between members. Copy one, change its `site.json` and
`style.css`, and run `node templates/kit/serve.mjs <folder>`.

**To build a website with it, read [the guide](docs/GUIDE.md)**. It builds
[a small notice board](examples/notice-board/) step by step.

| Ada                                 | Firmamentum                                  |
|-------------------------------------|----------------------------------------------|
| `type Percent is range 0 .. 100`    | `range('Percent', 0, 100)`                    |
| overflow raises Constraint_Error    | `add`, `sub`, `mul`, `div`, `rem`, `mod` checked |
| `type U8 is mod 256`                | `modular('U8', 256)`, wrapping, bit operations |
| `type Colour is (Red, Green, Blue)` | `enumeration('Colour', ['Red', 'Green', 'Blue'])` |
| `subtype Even is Integer with Dynamic_Predicate` | `subtype('Even', Integer, v => v % 2 === 0)` |
| record types                        | `record('Point', { X: Integer, Y: Integer })`, frozen values, no field added or lost |
| `(P with delta Y => 7)`             | `Point.with(p, { Y: 7 })`                     |
| `Type_Invariant`                    | `record(..., { invariant })`                  |
| array types                         | `array_type('Row', Index, Natural)`, bounds checked on every read and write |
| bounded vectors                     | `list_type('Points', Point, { max: 100 })`: frozen arrays, every element checked |
| `Ada.Calendar`                      | `Time` and `Duration`, different types: `add(t, d)`, `difference(a, b)`; no Time + Time |
| reading data from outside           | `from_json(Notices, data)`: records and lists made and checked all the way down |
| `Pre`, `Post`, `'Old`               | `contract(name, { pre, old, post }, body)`    |
| `pragma Assert`                     | `assert(condition, message)`                  |
| `-gnata` off                        | `set_contracts(false)`; type checks stay on   |

Rules it keeps everywhere:

- A value is a plain JavaScript value (a number, a string, a frozen object);
  nothing is wrapped.
- NaN, the infinities, `-0`, lone surrogates and unsafe integers never get
  into a value.
- A predicate, invariant or contract must return exactly `true` or `false`.
  Anything else is a mistake in the program and raises `Program_Error`.
- Error messages never run a value's own `toString`.
- Types, and the values they make, are frozen.
- Only a type Firmamentum made is a type: an object with `check` and `valid`
  methods cannot stand in for one.
- Built-ins replaced after Firmamentum loads change none of its checks. It
  keeps its own copies of what they rely on (`WeakSet.prototype.has`,
  `RegExp.prototype.exec`, `Object.freeze`, ...), never walks a list through
  its iterator, and builds values past any setter planted on a prototype.
  `lock_builtins()` goes further and stops the replacing itself: call it
  first thing, after any polyfills.

## The user interface

```js
const Counter = component('Counter', {
  props: record('Counter_Props', { Start: Integer }),
  state: record('Counter_State', { Count: Integer }),
  init: (p) => Counter.state.make({ Count: p.Start }),
  messages: { Increment: null, Set: Integer },
  update: (s, name, payload) =>
    Counter.state.with(s, { Count: name === 'Increment' ? s.Count + 1 : payload }),
  view: (p, s, send) =>
    h('div', null,
      h('span', null, 'Count: ', s.Count),
      h('button', { on_click: () => send('Increment') }, '+')),
});
mount(Counter, { Start: 0 }, document.getElementById('app'));
```

- **No HTML text, ever.** Pages are built with `h`; text is always a text
  node. There is no `innerHTML`, no `script`, `iframe` or `style` element, no
  `onclick="..."`: only the tags, attributes and events in `ui.js`'s tables.
- **Addresses** (`href`, `src`, `cite`) go only to http, https, mailto or a
  relative address, read as a browser reads them; a picture may also be a
  data: PNG, GIF, JPEG or WebP. A relative address with a colon in its
  first part is refused too, though harmless: rare, and the careful side.
  `url_or_nothing` turns a user's bad address into none.
- `target` adds `rel="noopener noreferrer"`; a button is `type="button"`
  unless it says otherwise.
- **State changes only by a declared message**, its payload typed, through
  `update`. All or nothing: the new state and every view are checked before
  the page is touched; on failure both stay as they were and the error goes
  to `on_error`.
- A message sent while a view is computed is `Program_Error`. More than
  10,000 messages following from one is a loop, stopped and reported.
- Fields (`value`, `checked`) show the state, not what was last typed.
- Timers belong to components (`every: { Tick: 1000 }`): started when the
  component is shown, always stopped when it goes.
- `mount` returns `send`, so a server's reply arrives as a checked message.
- `format_time` and `format_ago` ("5 minutes ago") in the reader's language,
  refusing an invalid date, language or zone.
- Keyed children keep their nodes; keys are all or none, never repeated.
- **Every view is checked for accessibility** as it is drawn: pictures need
  `alt`, buttons and links a name, fields a label; headings may not skip a
  level, and no `id` is used twice. No `id` or `name` may shadow the page's
  own (`<img name="createElement">`, `<input name="submit">`: DOM clobbering).
- Lengths (`height_px`, `width_px`) go through the element's style object,
  which the policy allows, never as a `style` attribute.

### Deploy with a strict policy

Firmamentum needs no inline script, no `eval` and no HTML strings, so serve
it with a policy that forbids them. JavaScript cannot stop other code on
the page; the browser can:

```
Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'self';
  img-src 'self' data:; style-src 'self'; base-uri 'none'; form-action 'self';
  frame-ancestors 'none'; require-trusted-types-for 'script'; trusted-types 'none'
```

## Tests

- `npm test`: the library and the interface, against a small stand-in DOM;
  and 36 guards checked with 39 built-ins replaced after loading (the URL
  getters among them), then again with them locked.
- `npm run coverage`: the same, failing unless every line, branch and
  function of `src/` is run.
- `npm run mutants`: plants about 700 faults in `src/`, one at a time (a
  comparison turned round, a check removed, a bound moved by one), each in
  its own copy, and fails unless the tests catch every one. The few that
  change nothing are listed, each with its reason, in
  `tools/mutants-equivalent.txt`. It takes about half an hour.
- `npm run fuzz`: 40,000 hostile addresses and elements, the addresses judged
  by the URL standard (Node's parser), not by Firmamentum; and random update
  sessions, each page compared with one drawn afresh. `FUZZ_SEED` replays.
- `npm run test:browser`: Chromium, Firefox and WebKit (Safari's engine, as
  WebKitGTK's MiniBrowser, run on an Xvfb display of its own), under the
  policy above (`style-src 'none'`, `form-action 'none'` there). It first
  checks the policy is in force, then locks the built-ins and drives the
  library and the example site as a visitor would, then checks that nothing
  caused a report of its own. A browser not installed is reported and
  skipped.
- `npm run serve`: the example site at http://127.0.0.1:8000/, with the
  strict policy.


## Licence

MIT; see LICENSE.
