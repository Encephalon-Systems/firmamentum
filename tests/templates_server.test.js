// The templates' server, over real HTTP: accounts and sessions, what it
// refuses before any feature sees a request, and each feature's rules.
import { test, before, after } from 'node:test';
import { strict as A } from 'node:assert';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync, rmSync, statSync, cpSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { site_server } from '../templates/kit/serve.mjs';
import { home_of, drop_oldest } from '../templates/kit/server/http.mjs';
import { shown_name } from '../templates/kit/server/features/common.mjs';
import { open_store } from '../templates/kit/server/store.mjs';
import { record, Positive, time_of } from '../src/index.js';

const ORIGIN = 'http://site.test';
let folder;
let server;
let base;
let accounts;

before(async () => {
  folder = mkdtempSync(join(tmpdir(), 'firmamentum-site-'));
  writeFileSync(join(folder, 'site.json'), JSON.stringify({
    Title: 'Test site', Features: ['Comments', 'Forum', 'Social', 'Mail'], Admins: ['boss'],
    Categories: [{ Key: 'general', Title: 'General' }], Limits: { Comment: 100 },
  }));
  writeFileSync(join(folder, 'index.html'), '<!DOCTYPE html><title>t</title>');
  writeFileSync(join(folder, 'style.css'), 'body{}');
  mkdirSync(join(folder, '.hidden'));
  writeFileSync(join(folder, '.hidden', 'x.css'), 'secret');
  ({ server, accounts } = site_server(folder, { origin: ORIGIN, log: () => {} }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => {
  server.close();
  rmSync(folder, { recursive: true, force: true });
});

/** A visitor with their own cookies. */
function visitor() {
  let cookie = '';
  const keep = (res) => {
    const set = res.headers.getSetCookie();
    for (const c of set) {
      const [pair] = c.split(';');
      cookie = pair.endsWith('=') ? '' : pair;
    }
    return res;
  };
  return {
    get cookie() {
      return cookie;
    },
    set cookie(c) {
      cookie = c;
    },
    async get(path) {
      const res = keep(await fetch(base + path, { headers: cookie ? { Cookie: cookie } : {} }));
      return { status: res.status, body: await res.json() };
    },
    async post(path, body, extra = {}) {
      const res = keep(await fetch(base + path, {
        method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body),
        headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}), ...extra },
      }));
      return { status: res.status, body: await res.json(), headers: res.headers };
    },
  };
}

const PASSWORD = 'a long enough password';
async function member(name, display = name) {
  const v = visitor();
  const r = await v.post('/api/account/signup', { Name: name, Display: display, Password: PASSWORD });
  A.deepEqual(r.body, { Ok: true, Problem: '' }, name);
  return v;
}

test('accounts: join, who am I, sign out, sign in, a wrong password', async () => {
  const ann = visitor();
  A.equal((await ann.get('/api/account/me')).body.Signed_In, false);
  const joined = await ann.post('/api/account/signup', { Name: 'ann', Display: 'Ann', Password: PASSWORD });
  A.equal(joined.body.Ok, true);
  const set = joined.headers.get('set-cookie');
  A.match(set, /^sid=[A-Za-z0-9_-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
  A.deepEqual((await ann.get('/api/account/me')).body, { Signed_In: true, Name: 'ann', Display: 'Ann', Admin: false });
  A.equal((await ann.post('/api/account/signup', { Name: 'ann', Display: 'X', Password: PASSWORD })).body.Problem, 'That name is taken. Try another.');
  await ann.post('/api/account/logout', {});
  A.equal(ann.cookie, '');
  A.equal((await ann.get('/api/account/me')).body.Signed_In, false);
  A.equal((await ann.post('/api/account/login', { Name: 'ann', Password: 'wrong one!!' })).body.Problem, 'That name and password do not match.');
  A.equal((await ann.post('/api/account/login', { Name: 'nobody', Password: 'wrong one!!' })).body.Problem, 'That name and password do not match.', 'the same words for a name that does not exist');
  A.equal((await ann.post('/api/account/login', { Name: 'ann', Password: PASSWORD })).body.Ok, true);
  A.equal((await ann.get('/api/account/me')).body.Name, 'ann');
});

test('accounts: what a new account may not be', async () => {
  const v = visitor();
  const no = async (body) => (await v.post('/api/account/signup', body)).body;
  A.equal((await no({ Name: 'Ann', Display: 'A', Password: PASSWORD })).Ok, false, 'capitals');
  A.equal((await no({ Name: 'an', Display: 'A', Password: PASSWORD })).Ok, false, 'too short');
  A.equal((await no({ Name: 'bob', Display: 'B', Password: 'short' })).Ok, false);
  A.equal((await no({ Name: 'bobby', Display: 'B', Password: 'xxbobbyxxxx' })).Problem, 'The password must not contain the name.');
  A.equal((await no({ Name: 'bob', Display: 'B', Password: PASSWORD, Admin: true })).Ok, false, 'a field it does not take');
  A.equal((await no({ Name: 'bob', Display: '', Password: PASSWORD })).Problem, 'Something is missing.');
});

test('accounts: five wrong passwords and the name waits', async () => {
  await member('carol');
  const v = visitor();
  for (let i = 0; i < 5; i++) await v.post('/api/account/login', { Name: 'carol', Password: 'not it at all' });
  A.equal((await v.post('/api/account/login', { Name: 'carol', Password: PASSWORD })).body.Problem, 'Too many tries. Wait a quarter of an hour.');
});

test('accounts: a new password signs out every other browser; a deleted account is gone', async () => {
  const dan = await member('dan');
  const other = visitor();
  await other.post('/api/account/login', { Name: 'dan', Password: PASSWORD });
  A.equal((await other.get('/api/account/me')).body.Signed_In, true);
  A.equal((await dan.post('/api/account/password', { Old: 'not it', New: 'another long password' })).body.Problem, 'The present password is not right.');
  A.equal((await dan.post('/api/account/password', { Old: PASSWORD, New: 'another long password' })).body.Ok, true);
  A.equal((await other.get('/api/account/me')).body.Signed_In, false, 'the other browser');
  A.equal((await dan.get('/api/account/me')).body.Signed_In, true, 'this one');
  await dan.post('/api/comments/new', { Thread: 'gone', Parent: 0, Text: 'I was here' });
  A.equal((await dan.post('/api/account/delete', { Password: 'another long password' })).body.Ok, true);
  A.equal((await dan.get('/api/account/me')).body.Signed_In, false);
  const c = (await visitor().get('/api/comments?thread=gone')).body[0];
  A.equal(c.Deleted, true);
  A.equal(c.Text, '');
  A.equal(c.Author, '');
  A.equal((await visitor().post('/api/account/login', { Name: 'dan', Password: 'another long password' })).body.Ok, false);
});

test('a session cookie that is not one signs nobody in', async () => {
  const v = visitor();
  for (const c of ['sid=x', `sid=${'A'.repeat(43)}`, 'sid=', `sid=${'A'.repeat(44)}`]) {
    v.cookie = c;
    A.equal((await v.get('/api/account/me')).body.Signed_In, false, c);
  }
});

test('the server refuses before any feature sees the request', async () => {
  const ann = visitor();
  const post = (headers, body = '{}') => fetch(`${base}/api/account/logout`, { method: 'POST', headers, body });
  A.equal((await post({ 'Content-Type': 'application/json' })).status, 403, 'no Origin');
  A.equal((await post({ Origin: 'http://evil.test', 'Content-Type': 'application/json' })).status, 403, 'another site');
  A.equal((await post({ Origin: ORIGIN, 'Content-Type': 'text/plain' })).status, 415, 'a form from another site would send this');
  A.equal((await post({ Origin: ORIGIN, 'Content-Type': 'application/json' }, 'x'.repeat(300_000))).status, 413);
  A.equal((await post({ Origin: ORIGIN, 'Content-Type': 'application/json' }, '{not json')).status, 400);
  A.equal((await post({ Origin: ORIGIN, 'Content-Type': 'application/json' }, '{"__proto__":{"x":1}}')).status, 400);
  A.equal((await fetch(`${base}/api/account/me`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: '{}' })).status, 405);
  A.equal((await fetch(`${base}/api/nothing`)).status, 404);
  A.equal((await ann.get(`/api/comments?thread=${'a'.repeat(501)}`)).status, 400, 'a query value too long');
  A.equal((await ann.get('/api/comments?thread=a&thread=b')).status, 400, 'a name twice');
  A.equal((await ann.get('/api/comments?thread=%3Cscript%3E')).status, 400);
});

test('files: the site\'s own and the page code, nothing else', async () => {
  const status = async (p) => (await fetch(base + p)).status;
  A.equal(await status('/'), 200);
  A.equal(await status('/style.css'), 200);
  A.equal(await status('/kit/client/app.js'), 200);
  A.equal(await status('/kit/shared/types.js'), 200);
  A.equal(await status('/kit/firmamentum/index.js'), 200);
  for (const p of ['/site.json', '/data/accounts.json', '/kit/server/http.mjs', '/kit/serve.mjs', '/kit/style.css',
    '/.hidden/x.css', '/%2e%2e/package.json', '/kit/client/../server/http.mjs', '/kit/firmamentum/../../package.json', '/x.mjs', '/style.css%00.js',
    '/%2Fsite.json', '/%2Fdata/accounts.json', '/%2F%2Fdata/accounts.json', '/data%2Faccounts.json', '/DATA/accounts.json', '/Site.json',
    '/data./accounts.json', '/data%20/accounts.json', '/%5Cdata/accounts.json', '/data%5Caccounts.json', '/kit/client%2F..%2Fserver/http.mjs']) {
    A.equal(await status(p), 404, p);
  }
  A.ok(existsSync(join(folder, 'data', 'accounts.json')), 'the data is there, only not served');
  const res = await fetch(`${base}/`);
  A.match(res.headers.get('content-security-policy'), /require-trusted-types-for 'script'/);
  A.equal(res.headers.get('x-frame-options'), 'DENY');
  A.equal(res.headers.get('strict-transport-security'), null, 'not over plain http');
  A.ok(!readFileSync(join(folder, 'data', 'accounts.json'), 'utf8').includes(PASSWORD), 'no password is kept');
});

test('comments: threads, replies four deep, edits, deletes, limits', async () => {
  const eve = await member('eve', 'Eve');
  const fay = await member('fay', 'Fay');
  await accounts.make_admin('boss', PASSWORD);
  const boss = visitor();
  await boss.post('/api/account/login', { Name: 'boss', Password: PASSWORD });
  const anon = visitor();
  A.equal((await anon.post('/api/comments/new', { Thread: 't1', Parent: 0, Text: 'hi' })).body.Problem, 'Sign in first.');
  A.equal((await eve.post('/api/comments/new', { Thread: 't1', Parent: 0, Text: 'one' })).body.Ok, true);
  let list = (await anon.get('/api/comments?thread=t1')).body;
  A.equal(list.length, 1);
  A.equal(list[0].Display, 'Eve');
  let parent = list[0].Id;
  for (let i = 0; i < 5; i++) {
    await fay.post('/api/comments/new', { Thread: 't1', Parent: parent, Text: `reply ${i}` });
    list = (await anon.get('/api/comments?thread=t1')).body;
    parent = list[list.length - 1].Id;
  }
  const by_id = new Map(list.map((c) => [c.Id, c]));
  const depth = (c) => (c.Parent === 0 ? 1 : 1 + depth(by_id.get(c.Parent)));
  A.equal(Math.max(...list.map(depth)), 4, 'never deeper than four');
  A.equal((await fay.post('/api/comments/new', { Thread: 't2', Parent: list[0].Id, Text: 'x' })).body.Problem, 'That comment is gone.', 'a parent in another thread');
  A.equal((await eve.post('/api/comments/new', { Thread: 't1', Parent: 0, Text: 'x'.repeat(101) })).body.Problem, 'A comment is at most 100 characters.', 'site.json\'s limit');
  A.equal((await eve.post('/api/comments/new', { Thread: 't1', Parent: 0, Text: '   ' })).body.Problem, 'Write something first.');
  const first = list[0].Id;
  A.equal((await fay.post('/api/comments/edit', { Id: first, Text: 'mine now' })).body.Problem, 'That is not yours to change.');
  A.equal((await boss.post('/api/comments/edit', { Id: first, Text: 'mine now' })).body.Problem, 'Only its author may edit a comment.', 'not even an admin');
  A.equal((await eve.post('/api/comments/edit', { Id: first, Text: 'one, changed' })).body.Ok, true);
  A.equal((await fay.post('/api/comments/delete', { Id: first })).body.Ok, false);
  A.equal((await boss.post('/api/comments/delete', { Id: first })).body.Ok, true, 'an admin may take it down');
  const after = (await anon.get('/api/comments?thread=t1')).body[0];
  A.deepEqual([after.Deleted, after.Text, after.Display], [true, '', '']);
  A.equal((await eve.post('/api/comments/delete', { Id: first })).body.Problem, 'There is no such comment.');
});

test('forum: topics, replies, pages, locking', async () => {
  const gus = await member('gus', 'Gus');
  const boss = visitor();
  await boss.post('/api/account/login', { Name: 'boss', Password: PASSWORD });
  A.equal((await gus.post('/api/forum/topics/new', { Category: 'nowhere', Title: 'T', Text: 'x' })).body.Problem, 'There is no such category.');
  A.equal((await gus.post('/api/forum/topics/new', { Category: 'general', Title: 'First topic', Text: 'Hello' })).body.Ok, true);
  const page = (await gus.get('/api/forum/topics?category=general')).body;
  A.equal(page.Category.Topics, 1);
  const topic = page.Topics[0];
  A.deepEqual([topic.Title, topic.Display, topic.Replies], ['First topic', 'Gus', 0]);
  for (let i = 0; i < 20; i++) {
    const r = await (i % 2 ? boss : gus).post('/api/forum/replies/new', { Topic: topic.Id, Text: `reply ${i}` });
    A.equal(r.body.Ok, true);   //  ten each: under the twenty an hour each may post
  }
  const t1 = (await gus.get(`/api/forum/topic?id=${topic.Id}`)).body;
  A.deepEqual([t1.Replies.length, t1.Pages, t1.Topic.Replies], [20, 2, 20]);
  A.equal((await gus.get(`/api/forum/topic?id=${topic.Id}&page=2`)).body.Replies.length, 1);
  A.equal((await gus.get(`/api/forum/topic?id=${topic.Id}&page=3`)).status, 404);
  A.equal((await gus.get(`/api/forum/topic?id=${topic.Id}&page=0`)).status, 400);
  A.equal((await gus.get('/api/forum/topic?id=999')).status, 404);
  A.equal((await gus.post('/api/forum/lock', { Id: topic.Id, Locked: true })).body.Problem, 'Only an admin may lock a topic.');
  A.equal((await boss.post('/api/forum/lock', { Id: topic.Id, Locked: true })).body.Ok, true);
  A.equal((await gus.post('/api/forum/replies/new', { Topic: topic.Id, Text: 'late' })).body.Problem, 'That topic is locked.');
  A.equal((await boss.post('/api/forum/replies/new', { Topic: topic.Id, Text: 'an admin may' })).body.Ok, true);
  const opening = t1.Replies[0].Id;
  A.equal((await boss.post('/api/forum/replies/edit', { Id: opening, Text: 'x' })).body.Problem, 'Only its author may edit a post.');
  A.equal((await gus.post('/api/forum/replies/edit', { Id: opening, Text: 'Hello again' })).body.Ok, true);
  A.equal((await gus.post('/api/forum/replies/delete', { Id: t1.Replies[2].Id })).body.Problem, 'That is not yours to change.', 'the boss\'s reply');
});

test('social: posts, a feed of those followed, likes, profiles', async () => {
  const hal = await member('hal', 'Hal');
  const ivy = await member('ivy', 'Ivy');
  A.equal((await hal.post('/api/social/posts/new', { Text: 'hal here' })).body.Ok, true);
  A.equal((await ivy.post('/api/social/posts/new', { Text: 'ivy here' })).body.Ok, true);
  A.equal((await ivy.post('/api/social/posts/new', { Text: 'x'.repeat(501) })).body.Ok, false);
  const feed = async (v) => (await v.get('/api/social/feed')).body.Posts.map((p) => p.Author);
  A.deepEqual(await feed(hal), ['hal'], 'only one\'s own until one follows');
  A.equal((await hal.post('/api/social/follow', { Name: 'hal', On: true })).body.Problem, 'Everyone sees their own posts already.');
  A.equal((await hal.post('/api/social/follow', { Name: 'nobody', On: true })).body.Problem, 'There is nobody by that name.');
  A.equal((await hal.post('/api/social/follow', { Name: 'ivy', On: true })).body.Ok, true);
  A.deepEqual(await feed(hal), ['ivy', 'hal']);
  const everyone = (await visitor().get('/api/social/feed')).body.Posts;
  A.ok(everyone.length >= 2, 'a visitor sees everyone');
  const ivy_post = everyone.find((p) => p.Author === 'ivy');
  A.equal((await hal.post('/api/social/like', { Id: ivy_post.Id, On: true })).body.Ok, true);
  A.equal((await hal.post('/api/social/like', { Id: ivy_post.Id, On: true })).body.Ok, true, 'twice is once');
  const liked = (await hal.get('/api/social/feed')).body.Posts.find((p) => p.Id === ivy_post.Id);
  A.deepEqual([liked.Likes, liked.Liked], [1, true]);
  await hal.post('/api/social/about', { About: 'I like walks.' });
  const profile = (await ivy.get('/api/social/profile?name=hal')).body;
  A.deepEqual([profile.About, profile.Following, profile.Followed], ['I like walks.', 1, false]);
  A.equal((await ivy.get('/api/social/profile?name=ivy')).body.Followers, 1);
  A.equal((await hal.post('/api/social/posts/delete', { Id: ivy_post.Id })).body.Problem, 'That is not yours to delete.');
  A.equal((await ivy.post('/api/social/posts/delete', { Id: ivy_post.Id })).body.Ok, true);
  A.equal((await visitor().get('/api/social/profile?name=Nobody!')).status, 404);
});

test('mail: letters, each person\'s own copy, nothing to strangers', async () => {
  const jo = await member('joe', 'Jo');
  const kim = await member('kim', 'Kim');
  const lee = await member('lee', 'Lee');
  A.equal((await jo.post('/api/mail/send', { To: ['nobody'], Subject: 'Hi', Text: 'x' })).body.Problem, 'There is nobody here called nobody.');
  A.equal((await jo.post('/api/mail/send', { To: [], Subject: 'Hi', Text: 'x' })).body.Problem, 'Say who the letter is for.');
  A.equal((await jo.post('/api/mail/send', { To: ['kim', 'lee', 'kim'], Subject: 'Hi', Text: 'Dear both' })).body.Ok, true);
  const box = (await kim.get('/api/mail/box?folder=Inbox')).body;
  A.deepEqual([box.Unread, box.Letters.length, box.Letters[0].From_Display], [1, 1, 'Jo']);
  A.deepEqual(box.Letters[0].To, ['kim', 'lee'], 'a name given twice is one recipient');
  const id = box.Letters[0].Id;
  A.equal((await visitor().get(`/api/mail/letter?id=${id}`)).status, 403);
  A.equal((await (await member('moe')).get(`/api/mail/letter?id=${id}`)).status, 404, 'not someone else\'s letter');
  A.equal((await kim.get(`/api/mail/letter?id=${id}`)).body.Text, 'Dear both');
  A.equal((await kim.get('/api/mail/box')).body.Unread, 0, 'read once opened');
  A.equal((await jo.get('/api/mail/box?folder=Sent')).body.Letters.length, 1);
  A.equal((await kim.post('/api/mail/delete', { Id: id })).body.Ok, true);
  A.equal((await kim.get('/api/mail/box')).body.Letters.length, 0);
  A.equal((await lee.get(`/api/mail/letter?id=${id}`)).body.Text, 'Dear both', 'still Lee\'s');
  A.equal((await visitor().get('/api/mail/box')).status, 403);
});

// ---------------------------------------------------- faults once found

/** A server of its own, with SETTINGS and the collections in DATA already there. */
async function another(settings, data = {}) {
  const f = mkdtempSync(join(tmpdir(), 'firmamentum-other-'));
  writeFileSync(join(f, 'site.json'), JSON.stringify({ Title: 'Other', Features: ['Comments', 'Forum', 'Social', 'Mail'], Categories: [{ Key: 'general', Title: 'General' }], ...settings }));
  mkdirSync(join(f, 'data'));
  for (const [k, v] of Object.entries(data)) writeFileSync(join(f, 'data', `${k}.json`), JSON.stringify(v));
  const logged = [];
  const made = site_server(f, { origin: ORIGIN, log: (x) => logged.push(x) });
  await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
  const outer = base;
  base = `http://127.0.0.1:${made.server.address().port}`;
  return {
    logged,
    close() {
      base = outer;
      made.server.close();
      rmSync(f, { recursive: true, force: true });
    },
  };
}

test('accounts: many tries at once are still five', async () => {
  await member('nan');
  const tries = await Promise.all(Array.from({ length: 12 }, (_, i) => visitor().post('/api/account/login', { Name: 'nan', Password: `guess ${i}` })));
  A.equal(tries.filter((r) => r.body.Problem === 'That name and password do not match.').length, 5);
  A.equal(tries.filter((r) => r.body.Problem === 'Too many tries. Wait a quarter of an hour.').length, 7);
});

test('accounts: signing in again and again neither counts as failing nor fills the site', async () => {
  const s = await another({ Max_Accounts: 2 });
  try {
    const first = await member('ann');
    const seen = [];
    for (let i = 0; i < 35; i++) {
      const v = visitor();
      A.equal((await v.post('/api/account/login', { Name: 'ann', Password: PASSWORD })).body.Ok, true, `${i}`);
      seen.push(v);
    }
    const in_ = async (v) => (await v.get('/api/account/me')).body.Signed_In;
    A.equal(await in_(first), false, 'the oldest went');
    A.deepEqual(await Promise.all(seen.slice(-11).map(in_)), [false, ...Array(10).fill(true)], 'the last ten stay');
    A.equal(await in_(await member('bob')), true, 'and there is room for others');
  } finally {
    s.close();
  }
});

test('accounts: what happens while a password is hashed is not undone or outlived', async () => {
  // Whichever of two requests at once is done first, a deleted account
  // stays deleted, and no session of it signs in whoever takes the name.
  for (const other of ['login', 'password']) {
    const name = `race_${other}`;
    for (let i = 0; i < 3; i++) {
      const v = await member(name);
      const late = visitor();
      const same = visitor();
      same.cookie = v.cookie;
      const [gone] = await Promise.all([
        v.post('/api/account/delete', { Password: PASSWORD }),
        other === 'login' ? late.post('/api/account/login', { Name: name, Password: PASSWORD })
          : same.post('/api/account/password', { Old: PASSWORD, New: 'another long password' }),
      ]);
      if (!gone.body.Ok) {   //  the new password came first
        A.equal((await same.post('/api/account/delete', { Password: 'another long password' })).body.Ok, true);
      }
      const next = await member(name, 'Someone else');   //  the name is free
      for (const old of [v, late, same]) A.equal((await old.get('/api/account/me')).body.Signed_In, false, other);
      A.equal((await next.post('/api/account/delete', { Password: PASSWORD })).body.Ok, true);
    }
  }
  const v = await member('renamer', 'Before');
  const same = visitor();
  same.cookie = v.cookie;
  const changing = v.post('/api/account/password', { Old: PASSWORD, New: 'another long password' });
  A.equal((await same.post('/api/account/display', { Display: 'After' })).body.Ok, true);
  A.equal((await changing).body.Ok, true);
  A.equal((await v.get('/api/account/me')).body.Display, 'After');
});

test('accounts: a request whose body comes slowly is from whoever is signed in when it ends', async () => {
  const v = await member('slow');
  const cookie = v.cookie;
  const body = '{"Display":"Back again"}';
  const answer = new Promise((ok, no) => {
    const req = request(`${base}/api/account/display`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'Content-Length': body.length, Cookie: cookie } }, (res) => {
      let text = '';
      res.on('data', (c) => { text += c; });
      res.on('end', () => ok(JSON.parse(text)));
    });
    req.on('error', no);
    req.write(body.slice(0, 5));
    v.post('/api/account/delete', { Password: PASSWORD }).then(() => req.end(body.slice(5)));
  });
  A.equal((await answer).Problem, 'Sign in first.');
  A.equal((await visitor().get('/api/social/profile?name=slow')).status, 404, 'still gone');
});

test('accounts: a name to show has something to see', async () => {
  for (const d of [' ', '\u00a0\u2003', '\u200b', '\n']) {
    A.equal((await visitor().post('/api/account/signup', { Name: 'blank', Display: d, Password: PASSWORD })).status, 400, JSON.stringify(d));
  }
  A.equal((await (await member('smile', '😀')).post('/api/account/display', { Display: ' ' })).status, 400);
  // One kept from before this was asked is shown by the account's name.
  const s = await another({}, {
    accounts: { last_id: 0, items: [{ Name: 'old', Display: ' ', About: '', Salt: '00', Hash: '00', Joined: { Milliseconds: 0 } }] },
    posts: { last_id: 1, items: [{ Id: 1, Author: 'old', Text: 'hi', Posted: { Milliseconds: 0 } }] },
  });
  try {
    A.equal((await visitor().get('/api/social/feed')).body.Posts[0].Display, 'old');
    A.equal((await visitor().get('/api/social/profile?name=old')).body.Display, 'old');
  } finally {
    s.close();
  }
});

test('mail: many unknown names, long letters, and a name taken by someone else', async () => {
  const s = await another({});
  try {
    const pat = await member('pat', 'Pat');
    const quin = await member('quin', 'Quin');
    const r = await pat.post('/api/mail/send', { To: Array.from({ length: 20 }, (_, i) => `nobody_${String(i).padStart(13, '0')}`), Subject: '', Text: 'x' });
    A.equal(r.status, 200);
    A.match(r.body.Problem, /^There is nobody here called (nobody_\d+(, )?){5} \(and 15 more\)\.$/);
    A.equal((await pat.post('/api/mail/send', { To: ['quin'], Subject: 'Hi', Text: '漢'.repeat(50_000) })).body.Ok, true, 'as long as a letter may be, in any script');
    A.equal((await pat.post('/api/account/delete', { Password: PASSWORD })).body.Ok, true);
    await member('pat', 'Another Pat');
    const l = (await quin.get('/api/mail/box')).body.Letters[0];
    A.deepEqual([l.From, l.From_Display], ['', 'Someone who left']);
    A.deepEqual(s.logged, []);
  } finally {
    s.close();
  }
});

test('limits count characters, as the types do; a body that is not UTF-8 is a bad request', async () => {
  const v = await member('emoji');
  A.equal((await v.post('/api/social/posts/new', { Text: '😀'.repeat(500) })).body.Ok, true);
  A.equal((await v.post('/api/social/posts/new', { Text: '😀'.repeat(501) })).body.Ok, false);
  A.equal((await v.post('/api/comments/new', { Thread: 'e', Parent: 0, Text: '😀'.repeat(100) })).body.Ok, true);
  A.equal((await v.post('/api/comments/new', { Thread: 'e', Parent: 0, Text: '😀'.repeat(101) })).body.Ok, false);
  const res = await fetch(`${base}/api/account/login`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: new Uint8Array([123, 34, 255, 34, 125]) });
  A.equal(res.status, 400);
});

test('comments: a thread holds only what one reply can carry, and one grown past it still shows', async () => {
  const made = (Id, Thread, Text) => ({ Id, Thread, Parent: 0, Author: 'rae', Text, Posted: { Milliseconds: 0 }, Edited: false, Deleted: false });
  const items = [
    ...Array.from({ length: 5001 }, (_, i) => made(i + 1, 'many', 'x')),
    ...Array.from({ length: 401 }, (_, i) => made(6001 + i, 'long', 'x'.repeat(5000))),
    ...Array.from({ length: 400 }, (_, i) => made(7001 + i, 'full', 'x'.repeat(i === 0 ? 4990 : 5000))),
  ];
  const s = await another({}, { comments: { last_id: 9000, items } });
  try {
    const rae = await member('rae', 'Rae');
    const count = async (t) => (await rae.get(`/api/comments?thread=${t}`)).body.length;
    A.deepEqual([await count('many'), await count('long'), await count('full')], [5000, 400, 400]);
    const full = 'This page has as many comments as it can hold.';
    const add = async (Thread, Text) => (await rae.post('/api/comments/new', { Thread, Parent: 0, Text })).body.Problem;
    A.equal(await add('many', 'x'), full);
    A.equal(await add('full', 'x'.repeat(11)), full);
    A.equal((await rae.post('/api/comments/edit', { Id: 7001, Text: 'x'.repeat(5001 - 1) })).body.Ok, true, 'just fits');
    A.equal(await add('full', 'x'), full);
    A.equal(await add('elsewhere', 'x'), '');
    A.deepEqual(s.logged, []);
  } finally {
    s.close();
  }
});

test('settings that are wrong stop the server, saying where', () => {
  const bad = mkdtempSync(join(tmpdir(), 'firmamentum-bad-'));
  const tries = [
    ['{', /not JSON/],
    ['{"Features":[]}', /Title/],
    ['{"Title":"x","Features":["Chat"]}', /Chat/],
    ['{"Title":"x","Features":["Forum"]}', /a forum needs at least one entry in Categories/],
    ['{"Title":"x","Limits":{"Comment":9000}}', /Comment/],
    ['{"Title":"x","Admins":["Not A Name"]}', /Admins/],
    ['{"Title":"x","Server":{"Origin":"javascript:alert(1)"}}', /Origin/],
  ];
  try {
    for (const [text, says] of tries) {
      writeFileSync(join(bad, 'site.json'), text);
      A.throws(() => site_server(bad, { data: join(bad, 'data') }), says, text);
    }
  } finally {
    rmSync(bad, { recursive: true, force: true });
  }
});

test('an admin\'s name is not for whoever asks first', async () => {
  const site = await other_site({ Admins: ['owner', 'second'] });
  try {
    const v = site.visitor();
    const taken = await v.post('/api/account/signup', { Name: 'owner', Display: 'Me', Password: PASSWORD });
    A.equal(taken.Problem, 'That name is kept for whoever runs this site. Try another.');
    await A.rejects(site.accounts.make_admin('stranger', PASSWORD), /stranger is not in the Admins/);
    await A.rejects(site.accounts.make_admin('owner', 'short'), /10 to 200/);
    await A.rejects(site.accounts.make_admin('owner', 'my owner password'), /must not contain the name/);
    A.equal(await site.accounts.make_admin('owner', PASSWORD), true);
    A.equal((await v.post('/api/account/login', { Name: 'owner', Password: PASSWORD })).Ok, true);
    A.equal((await v.get('/api/account/me')).Admin, true);
    A.equal(await site.accounts.make_admin('owner', 'another long password'), false, 'there already');
    A.equal((await v.get('/api/account/me')).Signed_In, false, 'signed out everywhere');
    A.equal((await v.post('/api/account/login', { Name: 'owner', Password: 'another long password' })).Ok, true);
    A.equal((await v.post('/api/account/delete', { Password: 'another long password' })).Ok, true);
    A.equal((await v.post('/api/account/signup', { Name: 'owner', Display: 'Me', Password: PASSWORD })).Ok, false, 'nor once it is deleted');
  } finally {
    site.stop();
  }
});

test('make_admin.mjs makes the account, and will not while the site runs', async () => {
  const site = await other_site({ Admins: ['owner'] });
  const port = site.port;
  const run = (name) => new Promise((done) => {
    const p = spawn(process.execPath, ['templates/kit/make_admin.mjs', site.folder, ...name]);
    let said = '';
    p.stdout.on('data', (d) => { said += d; });
    p.stderr.on('data', (d) => { said += d; });
    p.on('close', (code) => done([code, said]));
    p.stdin.on('error', () => {});
    p.stdin.end(`${PASSWORD}\n`);
  });
  try {
    writeFileSync(join(site.folder, 'site.json'), JSON.stringify({ ...site.settings, Server: { Port: port } }));
    const [busy, why] = await run(['owner']);
    A.equal(busy, 1);
    A.match(why, /Stop the site first/);
    site.stop_server();
    const [ok, said] = await run(['owner']);
    A.equal(ok, 0, said);
    A.match(said, /owner now has an account/);
    A.ok(!said.includes(PASSWORD));
    A.match(readFileSync(join(site.folder, 'data', 'accounts.json'), 'utf8'), /"owner"/);
    A.equal((await run([]))[0], 2);
  } finally {
    site.stop();
  }
});

test('accounts: a stolen session cannot guess the password, nor lock the owner out', async () => {
  const wait = 'Too many tries. Wait a quarter of an hour.';
  for (const [path, body, wrong] of [
    ['password', (p) => ({ Old: p, New: 'another long password' }), 'The present password is not right.'],
    ['delete', (p) => ({ Password: p }), 'The password is not right.'],
  ]) {
    const name = `held_${path}`;
    const thief = await member(name);
    const tries = await Promise.all(Array.from({ length: 8 }, (_, i) => thief.post(`/api/account/${path}`, body(`guess ${i}`))));   //  at once
    A.deepEqual(tries.map((r) => r.body.Problem).sort(), [...Array(5).fill(wrong), ...Array(3).fill(wait)].sort());
    A.equal((await thief.post(`/api/account/${path}`, body(PASSWORD))).body.Problem, wait, 'even the right one');
    A.equal((await thief.post(`/api/account/${path === 'delete' ? 'password' : 'delete'}`, path === 'delete' ? { Old: PASSWORD, New: 'another long password' } : { Password: PASSWORD })).body.Problem, wait, 'nor by the other form');
    const owner = visitor();
    A.equal((await owner.post('/api/account/login', { Name: name, Password: PASSWORD })).body.Ok, true);
    for (let i = 0; i < 4; i++) A.equal((await owner.post(`/api/account/${path}`, body('a slip'))).body.Problem, wrong);
    A.equal((await owner.post(`/api/account/${path}`, body(PASSWORD))).body.Ok, true);
  }
});

test('accounts: fifty a day from one address, counting only those made', async () => {
  let t = 1_800_000_000_000;
  const site = await other_site({ Server: { Behind_Proxy: true } }, { now: () => time_of(t) });
  const join_as = async (name, ip) => (await site.visitor({ 'X-Forwarded-For': ip }).post('/api/account/signup', { Name: name, Display: name, Password: PASSWORD }));
  try {
    // Two at once for one name: one is made, and the other counts for nothing.
    A.deepEqual((await Promise.all([join_as('twin', '203.0.113.1'), join_as('twin', '203.0.113.1')])).map((r) => r.Ok).sort(), [false, true]);
    const more = await Promise.all(Array.from({ length: 52 }, (_, i) => join_as(`bot_${i}`, '203.0.113.1')));
    A.equal(more.filter((r) => r.Ok).length, 49);
    A.equal(more.find((r) => !r.Ok).Problem, 'Too many accounts were made from your address today. Try again tomorrow.');
    A.equal((await join_as('other', '203.0.113.2')).Ok, true, 'another address');
    t += 3_600_000;
    A.equal((await join_as('hour', '203.0.113.1')).Ok, false);
    t += 86_400_000;
    A.equal((await join_as('day', '203.0.113.1')).Ok, true);
  } finally {
    site.stop();
  }
});

test('files: a copy of the data under another name is not served', async () => {
  const site = await other_site({});
  try {
    await site.visitor().post('/api/account/signup', { Name: 'ann', Display: 'Ann', Password: PASSWORD });
    for (const name of ['backup', 'data-old']) {
      cpSync(join(site.folder, 'data'), join(site.folder, name), { recursive: true });
      for (const file of ['accounts.json', 'accounts.JSON']) A.equal((await fetch(`${site.base}/${name}/${file}`)).status, 404);
    }
  } finally {
    site.stop();
  }
});

test('names: what hides or misleads is not one to be called by', async () => {
  const site = await other_site({});
  try {
    const v = site.visitor();
    await v.post('/api/account/signup', { Name: 'ann', Display: 'Ann', Password: PASSWORD });
    for (const Display of ['\u3164', '\u2800', ' \u200d ', '\u202egnp.exe', 'a\nb', 'The\u200bOwner', 'x\u2066', 'a\u2028b']) {
      A.equal((await v.post('/api/account/display', { Display })).Ok, false, JSON.stringify(Display));
    }
    for (const Display of ['Zoë O\u2019Neil', '\u5f20\u4f1f', '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645', '\u{1F469}\u200d\u{1F4BB}', '\u2764\ufe0f', '7']) {
      A.equal((await v.post('/api/account/display', { Display })).Ok, true, Display);
    }
  } finally {
    site.stop();
  }
  // One kept from before: the account's own name is shown in its place.
  A.equal(shown_name({ Name: 'old', Display: '\u202eold' }), 'old');
});

test('accounts: a stranger cannot keep a name\'s owner out, nor many together guess on', async () => {
  const site = await other_site({ Server: { Behind_Proxy: true } });
  const from = (ip) => site.visitor({ 'X-Forwarded-For': ip });
  const wait = 'Too many tries. Wait a quarter of an hour.';
  const login = async (ip, Password) => (await from(ip).post('/api/account/login', { Name: 'ann', Password }));
  try {
    await from('203.0.113.1').post('/api/account/signup', { Name: 'ann', Display: 'Ann', Password: PASSWORD });
    for (let i = 0; i < 5; i++) await login('203.0.113.9', 'x');
    A.equal((await login('203.0.113.9', PASSWORD)).Problem, wait);
    A.equal((await login('203.0.113.1', PASSWORD)).Ok, true, 'the owner, elsewhere');
    // 5 so far; 95 more from 19 other addresses is the hundred.
    await Promise.all(Array.from({ length: 95 }, (_, i) => login(`198.51.100.${i % 19}`, 'x')));
    A.equal((await login('203.0.113.1', PASSWORD)).Problem, wait);
  } finally {
    site.stop();
  }
});

test('addresses: an IPv6 home is one, however many it has', () => {
  for (const [a, four, three] of [
    ['2001:db8:1:2:3:4:5:6', '2001:db8:1:2::/64', '2001:db8:1::/48'],
    ['2001:0DB8:1:2::9', '2001:db8:1:2::/64', '2001:db8:1::/48'],
    ['2001:db8::7', '2001:db8:0:0::/64', '2001:db8:0::/48'],
    ['::1', '0:0:0:0::/64', '0:0:0::/48'],
    ['fe80::1%eth0', 'fe80:0:0:0::/64', 'fe80:0:0::/48'],
    ['::ffff:203.0.113.5', '203.0.113.5', '203.0.113.5'],
    ['203.0.113.5', '203.0.113.5', '203.0.113.5'],
    ['', '', ''],
  ]) A.deepEqual([home_of(a, 4), home_of(a, 3)], [four, three], a);
  const m = new Map([[1, 0], [2, 0], [3, 0]]);
  drop_oldest(m, 2);
  drop_oldest(m, 2);
  A.deepEqual([...m.keys()], [2, 3]);
});

test('accounts: fifty a day for a whole IPv6 network', async () => {
  const site = await other_site({ Server: { Behind_Proxy: true } });
  try {
    const made = await Promise.all(Array.from({ length: 53 }, (_, i) => site.visitor({ 'X-Forwarded-For': `2001:db8:1:${i % 9}::${i + 1}` })
      .post('/api/account/signup', { Name: `six_${i}`, Display: 'x', Password: PASSWORD })));
    A.equal(made.filter((r) => r.Ok).length, 50);
  } finally {
    site.stop();
  }
});

test('comments: a full thread finds room in what was taken down', async () => {
  const one = (Id, Parent, Deleted) => ({ Id, Thread: 'home', Parent, Author: 'spam', Text: Deleted ? '' : 'x', Posted: { Milliseconds: 0 }, Edited: false, Deleted });
  // 1 is answered by 2, still there; the rest is gone, 4 under 3.
  const items = [one(1, 0, true), one(2, 1, false), one(3, 0, true), one(4, 3, true), ...Array.from({ length: 4996 }, (_, i) => one(i + 5, 0, true))];
  const s = await another({}, { comments: { last_id: 5000, items } });
  try {
    const v = await member('ann');
    A.equal((await v.post('/api/comments/new', { Thread: 'home', Parent: 0, Text: 'hello' })).body.Ok, true);
    A.deepEqual((await v.get('/api/comments?thread=home')).body.map((c) => c.Id), [1, 2, 5001]);
  } finally {
    s.close();
  }
});

test('an admin stops an account, and lets it back', async () => {
  const site = await other_site({ Admins: ['owner'] });
  try {
    await site.accounts.make_admin('owner', PASSWORD);
    const owner = site.visitor();
    await owner.post('/api/account/login', { Name: 'owner', Password: PASSWORD });
    const spam = site.visitor();
    await spam.post('/api/account/signup', { Name: 'spam', Display: 'Buy this', Password: PASSWORD });
    await spam.post('/api/comments/new', { Thread: 't', Parent: 0, Text: 'x' });
    await spam.post('/api/forum/topics/new', { Category: 'general', Title: 'Buy this', Text: 'x' });
    await spam.post('/api/social/posts/new', { Text: 'x' });
    await spam.post('/api/social/about', { About: 'x' });
    const stop = (v, Name, Take_Down = false) => v.post('/api/account/stop', { Name, Take_Down });
    A.equal((await stop(spam, 'owner')).Problem, 'Only an admin may do that.');
    A.equal((await spam.post('/api/account/allow', { Name: 'spam' })).Problem, 'Only an admin may do that.');
    A.equal((await stop(site.visitor(), 'spam')).Problem, 'Sign in first.');
    A.match((await stop(owner, 'owner')).Problem, /An admin cannot be stopped/);
    A.equal((await stop(owner, 'nobody')).Problem, 'There is nobody by that name.');

    A.equal((await stop(owner, 'spam')).Ok, true);
    A.equal((await spam.get('/api/account/me')).Signed_In, false, 'signed out');
    const login = async (Password) => (await spam.post('/api/account/login', { Name: 'spam', Password })).Problem;
    A.equal(await login(PASSWORD), 'This account was stopped by an admin.');
    A.equal(await login('wrong'), 'That name and password do not match.', 'told only to its owner');
    A.equal((await owner.get('/api/comments?thread=t'))[0].Text, 'x', 'what it wrote stays');
    A.equal((await owner.post('/api/account/allow', { Name: 'spam' })).Ok, true);
    A.equal(await login(PASSWORD), '');

    A.equal((await stop(owner, 'spam', true)).Ok, true);
    A.equal((await owner.get('/api/comments?thread=t'))[0].Deleted, true);
    A.equal((await owner.get('/api/forum/topics?category=general')).Topics[0].Title, 'This topic was taken down');
    A.equal((await owner.get('/api/social/feed?everyone=1')).Posts.length, 0);
    const left = await owner.get('/api/social/profile?name=spam');
    A.deepEqual([left.Display, left.About], ['spam', '']);
    A.equal((await spam.post('/api/account/signup', { Name: 'spam', Display: 'x', Password: PASSWORD })).Ok, false, 'the name is still taken');
  } finally {
    site.stop();
  }
});

test('a visitor who breaks off is no error of the server\'s', async () => {
  const logged = [];
  const site = await other_site({}, { log: (x) => logged.push(x) });
  try {
    await new Promise((done) => {
      const req = request(`${site.base}/api/account/login`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', 'Content-Length': 100 } });
      req.on('error', () => {}).on('close', done);
      req.write('{"a"');
      setTimeout(() => req.destroy(), 50);
    });
    await new Promise((r) => setTimeout(r, 100));
    A.deepEqual(logged, []);
  } finally {
    site.stop();
  }
});

test('behind a web server each visitor has their own limit; without one the header is nobody\'s', async () => {
  const flood = async (site, from) => {
    const last = [];
    for (let i = 0; i < 13; i++) last.push(...await Promise.all(Array.from({ length: 50 }, () => fetch(`${site.base}/api/account/me`, { headers: from(i) }).then(async (r) => { await r.arrayBuffer(); return r.status; }))));
    return last.filter((s) => s === 429).length;
  };
  const proxied = await other_site({ Server: { Behind_Proxy: true } });
  const plain = await other_site({});
  try {
    A.ok(await flood(proxied, () => ({ 'X-Forwarded-For': '203.0.113.1' })) > 0);
    const status = async (site, header) => (await fetch(`${site.base}/api/account/me`, { headers: { 'X-Forwarded-For': header } })).status;
    A.equal(await status(proxied, '203.0.113.2'), 200, 'another visitor is not held up');
    A.equal(await status(proxied, '203.0.113.9, 203.0.113.1'), 429, 'the last is the web server\'s word; the rest is the visitor\'s own');
    A.equal(await status(proxied, 'nonsense'), 200);
    A.ok(await flood(plain, (i) => ({ 'X-Forwarded-For': `203.0.113.${i}` })) > 0, 'no way round the limit');
  } finally {
    proxied.stop();
    plain.stop();
  }
});

test('what was taken down names nobody; taking much down is one write', async () => {
  const site = await other_site({});
  try {
    const v = site.visitor();
    await v.post('/api/account/signup', { Name: 'ann', Display: 'Ann', Password: PASSWORD });
    await v.post('/api/comments/new', { Thread: 't', Parent: 0, Text: 'x' });
    await v.post('/api/comments/delete', { Id: 1 });
    A.equal((await v.get('/api/comments?thread=t'))[0].Author, '');
    await v.post('/api/forum/topics/new', { Category: 'general', Title: 'T', Text: 'x' });
    await v.post('/api/forum/replies/delete', { Id: 1 });
    A.equal((await v.get('/api/forum/topic?id=1')).Replies[0].Author, '');
  } finally {
    site.stop();
  }
  const store = open_store(join(folder, 'bulk'));
  const Item = record('Bulk_Item', { Id: Positive });
  const c = store.collection('bulk', Item, { max: 3000 });
  const file = join(folder, 'bulk', 'bulk.json');
  A.equal(c.put_all(Array.from({ length: 2500 }, (_, i) => Item.make({ Id: i + 1 }))), true);
  A.equal(c.put_all(Array.from({ length: 501 }, (_, i) => Item.make({ Id: i + 2501 }))), false, 'all or none');
  A.deepEqual([c.size, c.next_id()], [2500, 2501]);
  const was = statSync(file).ino;
  c.remove_all([]);
  c.put_all([]);
  A.equal(statSync(file).ino, was, 'nothing to do writes nothing');
  c.remove_all(c.all().map((x) => x.Id));
  A.equal(JSON.parse(readFileSync(file, 'utf8')).items.length, 0);
});

/** Another site, its own folder and server, with SETTINGS over the plain ones. */
async function other_site(settings, options = {}) {
  const at = mkdtempSync(join(tmpdir(), 'firmamentum-site-'));
  const all = { Title: 'Another', Features: ['Comments', 'Forum', 'Social', 'Mail'], Categories: [{ Key: 'general', Title: 'General' }], ...settings };
  writeFileSync(join(at, 'site.json'), JSON.stringify(all));
  const made = site_server(at, { origin: ORIGIN, log: () => {}, ...options });
  await new Promise((r) => made.server.listen(0, '127.0.0.1', r));
  const { port } = made.server.address();
  const root = `http://127.0.0.1:${port}`;
  const stop_server = () => {
    made.server.close();
    made.server.closeAllConnections();
  };
  return {
    folder: at, settings: all, port, base: root, accounts: made.accounts, stop_server,
    stop() {
      stop_server();
      rmSync(at, { recursive: true, force: true });
    },
    visitor(extra = {}) {
      let cookie = '';
      const ask = async (path, init) => {
        const res = await fetch(root + path, { ...init, headers: { Origin: ORIGIN, 'Content-Type': 'application/json', Cookie: cookie, ...extra } });
        for (const c of res.headers.getSetCookie()) cookie = c.split(';')[0];
        return res.json();
      };
      return { get: (path) => ask(path, {}), post: (path, body) => ask(path, { method: 'POST', body: JSON.stringify(body) }) };
    },
  };
}
