// The templates' server, over real HTTP: accounts and sessions, what it
// refuses before any feature sees a request, and each feature's rules.
import { test, before, after } from 'node:test';
import { strict as A } from 'node:assert';
import { mkdtempSync, writeFileSync, mkdirSync, existsSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { site_server } from '../templates/kit/serve.mjs';

const ORIGIN = 'http://site.test';
let folder;
let server;
let base;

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
  ({ server } = site_server(folder, { origin: ORIGIN, log: () => {} }));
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
  A.equal((await post({ Origin: ORIGIN, 'Content-Type': 'application/json' }, 'x'.repeat(70_000))).status, 413);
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
    '/.hidden/x.css', '/%2e%2e/package.json', '/kit/client/../server/http.mjs', '/kit/firmamentum/../../package.json', '/x.mjs', '/style.css%00.js']) {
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
  const boss = await member('boss', 'The boss');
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
