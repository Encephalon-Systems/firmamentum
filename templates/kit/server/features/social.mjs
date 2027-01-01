// A small social network: short posts, profiles, following and likes.
// The feed shows the people one follows (and oneself); "everyone" shows
// every post. Newest first, twenty at a time.

import { record, string_type, Positive, Time, clock } from '../../firmamentum/index.js';
import { Name, Post, Posts, Feed, Profile, New_Post, Follow, Like, Which, New_About } from '../../shared/types.js';
import { Refusal } from '../http.mjs';
import { done, refused, display_of, shown_name, longer_than, rate } from './common.mjs';
import { Account } from '../accounts.mjs';

const Stored_Post = record('Stored_Post', { Id: Positive, Author: Name, Text: string_type('Stored_Post_Text', { max: 500 }), Posted: Time });
const Key = string_type('Pair_Key', { max: 60 });
const Stored_Like = record('Stored_Like', { Key, Post: Positive, Name });
const Stored_Follow = record('Stored_Follow', { Key, From: Name, To: Name });
const PAGE = 20;

/** @param {{ api: any, store: any, accounts: any, site: any, now?: () => any }} o */
export function install(o) {
  const now = o.now ?? (() => clock());
  const posts = o.store.collection('posts', Stored_Post, { max: o.site.Max_Items });
  const likes = o.store.collection('likes', Stored_Like, { max: o.site.Max_Items * 10, key: 'Key' });
  const follows = o.store.collection('follows', Stored_Follow, { max: o.site.Max_Accounts * 200, key: 'Key' });
  const often = rate(30, 3_600_000, () => now().Milliseconds);
  const limit = o.site.Limits.Post;

  /** @param {any} p @param {string} viewer */
  const shown = (p, viewer) => {
    const all = likes.all().filter((l) => l.Post === p.Id);
    return Post.make({
      Id: p.Id, Author: p.Author, Display: display_of(o.accounts, p.Author), Text: p.Text, Posted: p.Posted,
      Likes: all.length, Liked: viewer !== '' && all.some((l) => l.Name === viewer),
    });
  };
  /** Newest first, before post BEFORE (0: from the newest). @param {(p: any) => boolean} which @param {number} before @param {string} viewer */
  const page = (which, before, viewer) => {
    const list = posts.all().filter((p) => which(p) && (before === 0 || p.Id < before)).sort((a, b) => b.Id - a.Id);
    return { Posts: Posts.make(list.slice(0, PAGE).map((p) => shown(p, viewer))), More: list.length > PAGE };
  };
  /** @param {any} ctx */
  const before_of = (ctx) => {
    const b = ctx.query.before;
    if (b === undefined) return 0;
    if (!/^[1-9][0-9]{0,8}$/.test(b)) throw new Refusal('That address is not right.', 400);
    return Number(b);
  };

  o.api.get('/api/social/feed', Feed, (ctx) => {
    const viewer = ctx.me?.Name ?? '';
    const everyone = ctx.query.everyone === '1' || viewer === '';
    const followed = new Set(follows.all().filter((f) => f.From === viewer).map((f) => f.To));
    return Feed.make(page((p) => everyone || p.Author === viewer || followed.has(p.Author), before_of(ctx), viewer));
  });

  o.api.get('/api/social/profile', Profile, (ctx) => {
    const name = Name.valid(ctx.query.name) ? ctx.query.name : '';
    const a = o.accounts.get(name);
    if (!a) throw new Refusal('There is nobody by that name.', 404);
    const viewer = ctx.me?.Name ?? '';
    const { Posts: list, More } = page((p) => p.Author === name, before_of(ctx), viewer);
    return Profile.make({
      Name: a.Name, Display: shown_name(a), About: a.About, Joined: a.Joined,
      Followers: follows.all().filter((f) => f.To === name).length,
      Following: follows.all().filter((f) => f.From === name).length,
      Followed: viewer !== '' && follows.get(`${viewer}>${name}`) !== undefined,
      Posts: list, More,
    });
  });

  o.api.post('/api/social/posts/new', New_Post, (ctx, v) => {
    const me = o.accounts.need(ctx);
    if (v.Text.trim() === '') return refused('Write something first.');
    if (longer_than(v.Text, limit)) return refused(`A post is at most ${limit} characters.`);
    often(me.Name);
    if (!posts.put(Stored_Post.make({ Id: posts.next_id(), Author: me.Name, Text: v.Text, Posted: now() }))) {
      return refused('This site has as many posts as it can hold.');
    }
    return done;
  });

  o.api.post('/api/social/posts/delete', Which, (ctx, v) => {
    const me = o.accounts.need(ctx);
    const p = posts.get(v.Id);
    if (!p) return refused('That post is gone.');
    if (p.Author !== me.Name && !o.accounts.is_admin(me)) return refused('That is not yours to delete.');
    posts.remove(p.Id);
    for (const l of likes.all()) if (l.Post === p.Id) likes.remove(l.Key);
    return done;
  });

  o.api.post('/api/social/follow', Follow, (ctx, v) => {
    const me = o.accounts.need(ctx);
    if (v.Name === me.Name) return refused('Everyone sees their own posts already.');
    if (!o.accounts.get(v.Name)) return refused('There is nobody by that name.');
    const key = `${me.Name}>${v.Name}`;
    if (v.On) {
      if (!follows.put(Stored_Follow.make({ Key: key, From: me.Name, To: v.Name }))) return refused('That is as many as this site can hold.');
    } else {
      follows.remove(key);
    }
    return done;
  });

  o.api.post('/api/social/like', Like, (ctx, v) => {
    const me = o.accounts.need(ctx);
    if (!posts.get(v.Id)) return refused('That post is gone.');
    const key = `${v.Id}:${me.Name}`;
    if (v.On) likes.put(Stored_Like.make({ Key: key, Post: v.Id, Name: me.Name }));
    else likes.remove(key);
    return done;
  });

  o.api.post('/api/social/about', New_About, (ctx, v) => {
    const me = o.accounts.need(ctx);
    o.accounts.put(Account.with(me, { About: v.About.trim() }));
    return done;
  });

  o.accounts.when_gone((name) => {
    for (const p of posts.all()) {
      if (p.Author === name) {
        posts.remove(p.Id);
        for (const l of likes.all()) if (l.Post === p.Id) likes.remove(l.Key);
      }
    }
    for (const l of likes.all()) if (l.Name === name) likes.remove(l.Key);
    for (const f of follows.all()) if (f.From === name || f.To === name) follows.remove(f.Key);
  });
}
