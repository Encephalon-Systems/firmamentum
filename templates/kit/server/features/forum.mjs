// A forum: the categories site.json lists, topics in them, replies in
// pages of twenty. An author may edit and delete their own posts; an admin
// may delete any and lock a topic.

import { record, string_type, Positive, Boolean, Time, clock } from '../../firmamentum/index.js';
import {
  Category_Key, Topic_Title, Category, Categories, Topic, Topics, Topic_Page, Reply, Replies, Thread_Page,
  New_Topic, New_Reply, Reply_Edit, Which, Lock,
} from '../../shared/types.js';
import { Refusal } from '../http.mjs';
import { done, refused, display_of, longer_than, rate, number_in, page_of } from './common.mjs';

const Stored_Topic = record('Stored_Topic', {
  Id: Positive, Category: Category_Key, Title: Topic_Title, Author: string_type('Topic_Owner', { max: 20 }),
  Started: Time, Last: Time, Locked: Boolean,
});
const Stored_Reply = record('Stored_Reply', {
  Id: Positive, Topic: Positive, Author: string_type('Reply_Owner', { max: 20 }),
  Text: string_type('Stored_Reply_Text', { max: 20000 }), Posted: Time, Edited: Boolean, Deleted: Boolean,
});
const PAGE = 20;

/** @param {{ api: any, store: any, accounts: any, site: any, now?: () => any }} o */
export function install(o) {
  const now = o.now ?? (() => clock());
  const topics = o.store.collection('topics', Stored_Topic, { max: o.site.Max_Items });
  const replies = o.store.collection('replies', Stored_Reply, { max: o.site.Max_Items * 10 });
  const often = rate(20, 3_600_000, () => now().Milliseconds);
  const limit = o.site.Limits.Forum;

  /** @param {string} key */
  const category = (key) => {
    const c = o.site.Categories.find((/** @type {any} */ x) => x.Key === key);
    if (!c) throw new Refusal('There is no such category.', 404);
    return Category.make({ Key: c.Key, Title: c.Title, About: c.About, Topics: topics.all().filter((t) => t.Category === key).length });
  };
  /** @param {number} id */
  const replies_of = (id) => replies.all().filter((r) => r.Topic === id).sort((a, b) => a.Id - b.Id);
  /** @param {any} t */
  const shown_topic = (t) => Topic.make({
    Id: t.Id, Category: t.Category, Title: t.Title, Author: t.Author, Display: display_of(o.accounts, t.Author),
    Started: t.Started, Last: t.Last, Replies: Math.max(0, replies_of(t.Id).length - 1), Locked: t.Locked,
  });
  /** @param {any} r */
  const shown_reply = (r) => Reply.make({
    Id: r.Id, Author: r.Deleted ? '' : r.Author, Display: r.Deleted ? '' : display_of(o.accounts, r.Author),
    Text: r.Deleted ? '' : r.Text, Posted: r.Posted, Edited: r.Edited, Deleted: r.Deleted,
  });
  /** @param {string} text */
  const fits = (text) => (text.trim() === '' ? 'Write something first.' : longer_than(text, limit) ? `A post is at most ${limit} characters.` : null);

  o.api.get('/api/forum/categories', Categories, () => Categories.make(o.site.Categories.map((/** @type {any} */ c) => category(c.Key))));

  o.api.get('/api/forum/topics', Topic_Page, (ctx) => {
    const key = Category_Key.valid(ctx.query.category) ? ctx.query.category : '';
    const c = category(key);
    const list = topics.all().filter((t) => t.Category === key).sort((a, b) => b.Last.Milliseconds - a.Last.Milliseconds || b.Id - a.Id);
    const { items, pages } = page_of(list, number_in(ctx, 'page', 1), PAGE);
    return Topic_Page.make({ Category: c, Topics: Topics.make(items.map(shown_topic)), Page: number_in(ctx, 'page', 1), Pages: pages });
  });

  o.api.get('/api/forum/topic', Thread_Page, (ctx) => {
    const t = topics.get(number_in(ctx, 'id'));
    if (!t) throw new Refusal('There is no such topic.', 404);
    const page = number_in(ctx, 'page', 1);
    const { items, pages } = page_of(replies_of(t.Id), page, PAGE);
    return Thread_Page.make({ Topic: shown_topic(t), Replies: Replies.make(items.map(shown_reply)), Page: page, Pages: pages });
  });

  o.api.post('/api/forum/topics/new', New_Topic, (ctx, v) => {
    const me = o.accounts.need(ctx);
    category(v.Category);
    if (v.Title.trim() === '') return refused('A topic needs a title.');
    const wrong = fits(v.Text);
    if (wrong) return refused(wrong);
    often(me.Name);
    const id = topics.next_id();
    const t = now();
    if (!topics.put(Stored_Topic.make({ Id: id, Category: v.Category, Title: v.Title.trim(), Author: me.Name, Started: t, Last: t, Locked: false }))) {
      return refused('This forum has as many topics as it can hold.');
    }
    replies.put(Stored_Reply.make({ Id: replies.next_id(), Topic: id, Author: me.Name, Text: v.Text, Posted: t, Edited: false, Deleted: false }));
    return done;
  });

  o.api.post('/api/forum/replies/new', New_Reply, (ctx, v) => {
    const me = o.accounts.need(ctx);
    const t = topics.get(v.Topic);
    if (!t) return refused('That topic is gone.');
    if (t.Locked && !o.accounts.is_admin(me)) return refused('That topic is locked.');
    const wrong = fits(v.Text);
    if (wrong) return refused(wrong);
    often(me.Name);
    const at = now();
    if (!replies.put(Stored_Reply.make({ Id: replies.next_id(), Topic: t.Id, Author: me.Name, Text: v.Text, Posted: at, Edited: false, Deleted: false }))) {
      return refused('This forum has as many posts as it can hold.');
    }
    topics.put(Stored_Topic.with(t, { Last: at }));
    return done;
  });

  /** @param {any} ctx @param {number} id */
  const own = (ctx, id) => {
    const me = o.accounts.need(ctx);
    const r = replies.get(id);
    if (!r || r.Deleted) throw new Refusal('There is no such post.', 404);
    if (r.Author !== me.Name && !o.accounts.is_admin(me)) throw new Refusal('That is not yours to change.');
    return r;
  };

  o.api.post('/api/forum/replies/edit', Reply_Edit, (ctx, v) => {
    const r = own(ctx, v.Id);
    if (r.Author !== ctx.me.Name) return refused('Only its author may edit a post.');
    const wrong = fits(v.Text);
    if (wrong) return refused(wrong);
    replies.put(Stored_Reply.with(r, { Text: v.Text, Edited: true }));
    return done;
  });

  o.api.post('/api/forum/replies/delete', Which, (ctx, v) => {
    const r = own(ctx, v.Id);
    replies.put(Stored_Reply.with(r, { Text: '', Deleted: true }));
    return done;
  });

  o.api.post('/api/forum/lock', Lock, (ctx, v) => {
    const me = o.accounts.need(ctx);
    if (!o.accounts.is_admin(me)) return refused('Only an admin may lock a topic.');
    const t = topics.get(v.Id);
    if (!t) return refused('That topic is gone.');
    topics.put(Stored_Topic.with(t, { Locked: v.Locked }));
    return done;
  });

  o.accounts.when_gone((name, taken_down) => {
    replies.put_all(replies.all().filter((r) => r.Author === name).map((r) => Stored_Reply.with(r, { Author: '', Text: '', Deleted: true })));
    topics.put_all(topics.all().filter((t) => t.Author === name).map((t) => Stored_Topic.with(t, { Author: '', ...(taken_down ? { Title: 'This topic was taken down' } : {}) })));
  });
}
