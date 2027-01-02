// Comments under any page of the site, like Disqus: each page names its
// thread, replies nest up to four deep, the author may edit and delete,
// an admin may delete anything.

import { record, string_type, Natural, Positive, Boolean, Time, clock } from '../../firmamentum/index.js';
import { Thread, Comment, Comments, New_Comment, Comment_Edit, Which } from '../../shared/types.js';
import { Refusal } from '../http.mjs';
import { done, refused, display_of, longer_than, rate } from './common.mjs';

const Stored = record('Stored_Comment', {
  Id: Positive,
  Thread,
  Parent: Natural,
  Author: string_type('Stored_Author', { max: 20 }),
  Text: string_type('Stored_Text', { max: 5000 }),
  Posted: Time,
  Edited: Boolean,
  Deleted: Boolean,
});
const DEEPEST = 4;
// What one thread may hold, so that it always fits in one reply: comments,
// and text in all of them together.
const THREAD_MOST = Comments.max;
const THREAD_TEXT_MOST = 2_000_000;

/** @param {{ api: any, store: any, accounts: any, site: any, now?: () => any }} o */
export function install(o) {
  const now = o.now ?? (() => clock());
  const all = o.store.collection('comments', Stored, { max: o.site.Max_Items });
  const often = rate(30, 3_600_000, () => now().Milliseconds);

  /** @param {any} c */
  const depth = (c) => {
    let d = 1;
    for (let p = c.Parent; p !== 0 && d < 100; d++) p = all.get(p)?.Parent ?? 0;
    return d;
  };
  /** @param {any} c */
  const shown = (c) => Comment.make({
    Id: c.Id, Parent: c.Parent, Author: c.Deleted ? '' : c.Author, Display: c.Deleted ? '' : display_of(o.accounts, c.Author),
    Text: c.Deleted ? '' : c.Text, Posted: c.Posted, Edited: c.Edited, Deleted: c.Deleted,
  });
  /** The comments of THREAD, oldest first. @param {string} thread */
  const thread_of = (thread) => all.all().filter((c) => c.Thread === thread).sort((a, b) => a.Id - b.Id);
  /**
   * Forget those of LIST, a full thread, that were taken down and that
   * nothing still there answers: they hold places for nobody.
   * @param {any[]} list
   */
  const clear_out = (list) => {
    const by_id = new Map(list.map((c) => [c.Id, c]));
    const needed = new Set();
    for (const c of list) {
      for (let at = c.Deleted ? undefined : c; at && !needed.has(at.Id); at = by_id.get(at.Parent)) needed.add(at.Id);
    }
    all.remove_all(list.filter((c) => !needed.has(c.Id)).map((c) => c.Id));
  };
  /** How much text is in LIST. @param {any[]} list */
  const text_in = (list) => list.reduce((n, c) => n + c.Text.length, 0);
  /** Comment ID, and whether ME may change it. @param {any} ctx @param {number} id */
  const own = (ctx, id) => {
    const me = o.accounts.need(ctx);
    const c = all.get(id);
    if (!c || c.Deleted) throw new Refusal('There is no such comment.', 404);
    if (c.Author !== me.Name && !o.accounts.is_admin(me)) throw new Refusal('That is not yours to change.');
    return c;
  };

  o.api.get('/api/comments', Comments, (ctx) => {
    const thread = Thread.valid(ctx.query.thread) ? ctx.query.thread : null;
    if (thread === null) throw new Refusal('That address is not right.', 400);
    // All of it, unless it grew past the limits before there were any.
    const list = thread_of(thread).slice(0, THREAD_MOST);
    let room = THREAD_TEXT_MOST;
    const end = list.findIndex((c) => (room -= c.Text.length) < 0);
    return Comments.make((end < 0 ? list : list.slice(0, end)).map(shown));
  });

  o.api.post('/api/comments/new', New_Comment, (ctx, v) => {
    const me = o.accounts.need(ctx);
    if (v.Text.trim() === '') return refused('Write something first.');
    if (longer_than(v.Text, o.site.Limits.Comment)) return refused(`A comment is at most ${o.site.Limits.Comment} characters.`);
    let parent = v.Parent;
    if (parent !== 0) {
      const p = all.get(parent);
      if (!p || p.Thread !== v.Thread) return refused('That comment is gone.');
      if (depth(p) >= DEEPEST) parent = p.Parent;   //  deeper than that, a reply goes beside its parent
    }
    let list = thread_of(v.Thread);
    if (list.length >= THREAD_MOST) {
      clear_out(list);
      list = thread_of(v.Thread);
    }
    if (list.length >= THREAD_MOST || text_in(list) + v.Text.length > THREAD_TEXT_MOST) return refused('This page has as many comments as it can hold.');
    often(me.Name);
    const id = all.next_id();
    if (!all.put(Stored.make({ Id: id, Thread: v.Thread, Parent: parent, Author: me.Name, Text: v.Text, Posted: now(), Edited: false, Deleted: false }))) {
      return refused('This site has as many comments as it can hold.');
    }
    return done;
  });

  o.api.post('/api/comments/edit', Comment_Edit, (ctx, v) => {
    const c = own(ctx, v.Id);
    if (c.Author !== ctx.me.Name) return refused('Only its author may edit a comment.');
    if (v.Text.trim() === '') return refused('Write something first.');
    if (longer_than(v.Text, o.site.Limits.Comment)) return refused(`A comment is at most ${o.site.Limits.Comment} characters.`);
    if (text_in(thread_of(c.Thread)) - c.Text.length + v.Text.length > THREAD_TEXT_MOST) return refused('This page has as many comments as it can hold.');
    all.put(Stored.with(c, { Text: v.Text, Edited: true }));
    return done;
  });

  o.api.post('/api/comments/delete', Which, (ctx, v) => {
    const c = own(ctx, v.Id);
    all.put(Stored.with(c, { Text: '', Deleted: true }));
    return done;
  });

  o.accounts.when_gone((name) => {
    all.put_all(all.all().filter((c) => c.Author === name).map((c) => Stored.with(c, { Author: '', Text: '', Deleted: true })));
  });
}
