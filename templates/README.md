# Templates

Five ready-made sites. Copy one, change its words and its look, and run it.
None of them asks you to write JavaScript.

| Folder      | What it is                                                              |
|-------------|-------------------------------------------------------------------------|
| `login/`    | Accounts only: join, sign in and out, change the name or password, delete the account. Start here to build your own pages behind a sign-in. |
| `comments/` | Comments under any page of your site, like Disqus: replies nested four deep, editing, deleting, an admin who can take anything down. |
| `forum/`    | Categories, topics, replies in pages of twenty, editing, locking.      |
| `social/`   | Short posts, profiles, following, likes, a feed of the people you follow. |
| `mail/`     | Letters between the members of the site: an inbox, a sent folder, replies. |

Each of them has accounts. They are one kit (`kit/`) with five settings
files, so one site can have several: a forum with comments, say, or a social
site with mail. Put more than one in `Features`.

## Starting

You need [Node.js](https://nodejs.org/) 22 or later, and nothing else: there
is nothing to install.

```sh
node templates/kit/serve.mjs templates/forum
```

Then open the address it prints (http://127.0.0.1:8000/). To make your own
site, copy a template's folder anywhere and give that folder instead. The
kit stays where it is.

## What to change

Three files, and only these:

- **`site.json`**: the words and the settings (below).
- **`style.css`**: the look. The colours are at the top. The page uses only
  the class names in it, never a colour or size of its own.
- **`index.html`**: the frame of the page. Keep its three elements
  (`site-header`, `site-main`, `site-footer`) and its one script line.
  Everything else may change. Add any other pages you like, as plain HTML.

### site.json

Everything but `Title` may be left out.

| Setting         | What it does | If left out |
|-----------------|--------------|-------------|
| `Title`         | The site's name, in the header and the tab. | (needed) |
| `Tagline`       | A line under the name on the front page. | none |
| `Welcome`       | The front page's text. A blank line starts a new paragraph. | none |
| `Footer`        | The small print at the bottom. | none |
| `Features`      | Any of `"Comments"`, `"Forum"`, `"Social"`, `"Mail"`. | accounts only |
| `Open_Sign_Up`  | `false` to stop new accounts. | `true` |
| `Admins`        | Account names who may take anything down and lock topics. Nobody can join under one: you make the account (below). | nobody |
| `Categories`    | The forum's: `{ "Key": "help", "Title": "Help", "About": "..." }`. Keys are small letters, digits and `-`. | (needed for a forum) |
| `Limits`        | The longest `Comment`, `Post`, `Forum` post and `Mail` letter, in characters. Only smaller than 5000, 500, 20000 and 50000. | those |
| `Max_Accounts`  | The most accounts the site will hold. | 10,000 |
| `Max_Items`     | The most of each kind of thing (comments, posts...). | 100,000 |
| `Server`        | `Host`, `Port`, and `Origin`: the address visitors use, like `"https://example.org"`. `Behind_Proxy`: `true` when a web server is in front (below). | 127.0.0.1, 8000, `false` |

A setting that is wrong stops the server before it serves anything, and
says which one.

### Making an admin

Put the name in `Admins`, then, with the site stopped:

```sh
node templates/kit/make_admin.mjs templates/forum the_name
```

It asks for a password and makes the account. For a name that has an account
already, it changes the password and signs it out everywhere, so this is also
how an admin gets back in after forgetting one. Start the site again after it.

An admin's own account page has two more parts: one stops an account (it is
signed out and cannot sign in) and can take down everything it wrote; the
other lets it back in. Names are shown with an @ beside whatever each person
chose to be called, since two people may choose the same.

### Comments on your own pages

Two lines give any page of the site comments: the section where they go,
named by the page's own thread name, and the script in the head.

```html
<script type="module" src="/kit/client/embed.js"></script>
...
<section data-comments="my-first-post"></section>
```

`comments/article.html` is a whole example. A thread name is letters,
digits and `. _ / -`. Each name has its own comments.

## Putting it on the internet

- Run it behind a web server that gives it HTTPS (Caddy, nginx), on a
  computer of your own or one you rent. Set `Server.Origin` to the
  `https://` address. The session cookie then becomes `__Host-sid`, sent
  only over HTTPS, and the server asks browsers to use HTTPS always.
- Keep the `Host` as `127.0.0.1` so only the web server in front reaches it.
- **Back up the `data/` folder.** It is the whole site: accounts, posts,
  letters. It is never served. Its files are JSON, written whole and safely
  after each change. **Keep the copies outside the site's folder**, which is
  what the server shows the world. (It serves no `.json` file from there, but
  would serve a copy given another ending it knows, such as `.txt`.)
- Set `Server.Behind_Proxy` to `true`. The limits on requests and sign-in
  tries count by visitor's address, and behind a web server that address is
  in the `X-Forwarded-For` header. Without the setting all visitors share one
  limit, and a few of them at once use it up. Caddy sends the header by
  itself. nginx needs this line beside its `proxy_pass`:

  ```
  proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
  ```

  Leave it `false` with no web server in front: anyone could then write the
  header and have no limits.

## What it guards against

- **Passwords** are kept only as scrypt hashes, each with its own salt, and
  compared in constant time. Signing in to a name that does not exist takes
  as long as to one that does. Five wrong passwords for a name from one
  address make that address wait a quarter of an hour for it. So do thirty
  from one address for any names, and a hundred for one name from anywhere.
  A whole IPv6 network counts as one address.
  Someone already signed in gets five tries too, at changing the password or
  deleting the account. One address may make fifty accounts a day.
- **Sessions** are random, sent as a cookie that page scripts cannot read
  and other sites cannot make the browser send. Only a hash of each is kept.
  A new password signs out every other browser. An account may be signed in on
  ten at once; one more signs out the oldest.
- **Other sites** cannot act for a visitor. Every change must come from the
  site's own pages (its `Origin`) as JSON, which a form elsewhere cannot send.
- **What anyone sends** is read into its type before anything uses it:
  every field, every length, every number. The page draws text only as
  text, so no one can put a script into a comment.
- **Files**: only the site's own files and the page code are served. Never
  a `.json` file, `data/`, the server's code, a hidden file, or anything
  outside the folder.
- **Floods**: a body over 256 KB, a request slower than 15 seconds, or more
  than 600 requests a minute from one address is refused. Each account may
  post 20 to 30 times an hour.
- Every page is served with the strict policy: no inline scripts, no eval,
  no HTML strings, no framing by other sites.

## What it is not

- **Mail is not e-mail.** Letters go between the accounts of one site.
  Sending to other servers needs SMTP, a domain with SPF, DKIM and DMARC
  records, and a good name with the big mail providers, which no template
  can give.
- **The store is for a small site**: thousands of accounts, tens of
  thousands of posts. It keeps everything in memory and writes each
  collection whole. A bigger site would put a database behind
  `kit/server/store.mjs`, which the features use through a few functions.
- There is no way yet to reset a forgotten password: it would need e-mail
  to the outside world (above).

## Tests

- `node --test tests/templates_server.test.js`: the server over real HTTP:
  accounts, sessions, what it refuses, every feature's rules.
- `node tools/templates_test.mjs`: each template used in Chromium, Firefox
  and WebKit as a visitor would. It joins, posts, replies, edits, deletes
  and writes letters through the page's own forms, using a fresh copy of
  the template each time.
