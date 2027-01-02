// Mail between the site's own accounts: an inbox, a sent folder, letters
// to up to twenty people. Each person keeps their own copy, so deleting a
// letter deletes it for them alone.
//
// This is not e-mail to the outside world: sending to other servers needs
// SMTP, a domain with SPF, DKIM and DMARC records, and a reputation with
// the big providers, which no template can give. See templates/README.md.

import { record, string_type, Positive, Boolean, Time, clock } from '../../firmamentum/index.js';
import { Name, Folder, Subject, Recipients, Letter_Head, Letter_Heads, Box, Letter, New_Letter, Which } from '../../shared/types.js';
import { Refusal } from '../http.mjs';
import { done, refused, display_of, longer_than, rate, number_in, page_of } from './common.mjs';

const Stored_Letter = record('Stored_Letter', {
  Id: Positive, From: string_type('Letter_From', { max: 20 }), To: Recipients, Subject,
  Text: string_type('Stored_Mail', { max: 50000 }), Sent: Time,
});
const Copy = record('Copy', { Key: string_type('Copy_Key', { max: 60 }), Letter: Positive, Owner: Name, Folder, Read: Boolean });
const PAGE = 20;

/** @param {{ api: any, store: any, accounts: any, site: any, now?: () => any }} o */
export function install(o) {
  const now = o.now ?? (() => clock());
  const letters = o.store.collection('letters', Stored_Letter, { max: o.site.Max_Items });
  const copies = o.store.collection('copies', Copy, { max: o.site.Max_Items * 21, key: 'Key' });
  const often = rate(20, 3_600_000, () => now().Milliseconds);
  const limit = o.site.Limits.Mail;

  /** @param {any} c */
  const head = (c) => {
    const l = letters.get(c.Letter);
    return Letter_Head.make({
      Id: l.Id, From: l.From, From_Display: display_of(o.accounts, l.From), To: l.To,
      Subject: l.Subject, Sent: l.Sent, Read: c.Read,
    });
  };
  /** @param {string} owner @param {string} folder */
  const box_of = (owner, folder) => copies.all().filter((c) => c.Owner === owner && c.Folder === folder);

  o.api.get('/api/mail/box', Box, (ctx) => {
    const me = o.accounts.need(ctx);
    const folder = Folder.valid(ctx.query.folder) ? ctx.query.folder : 'Inbox';
    const list = box_of(me.Name, folder).sort((a, b) => b.Letter - a.Letter);
    const page = number_in(ctx, 'page', 1);
    const { items, pages } = page_of(list, page, PAGE);
    return Box.make({
      Folder: folder, Letters: Letter_Heads.make(items.map(head)),
      Unread: box_of(me.Name, 'Inbox').filter((c) => !c.Read).length, Page: page, Pages: pages,
    });
  });

  // Reading a letter marks it read. A GET that changes something is safe
  // here only because the session cookie is SameSite=Strict: another site
  // cannot make the browser send it.
  o.api.get('/api/mail/letter', Letter, (ctx) => {
    const me = o.accounts.need(ctx);
    const id = number_in(ctx, 'id');
    const mine = copies.all().filter((c) => c.Letter === id && c.Owner === me.Name);
    if (mine.length === 0) throw new Refusal('There is no such letter.', 404);
    const inbox = mine.find((c) => c.Folder === 'Inbox');
    if (inbox && !inbox.Read) copies.put(Copy.with(inbox, { Read: true }));
    const c = inbox ? copies.get(inbox.Key) : mine[0];
    return Letter.make({ Head: head(c), Text: letters.get(id).Text });
  });

  o.api.post('/api/mail/send', New_Letter, (ctx, v) => {
    const me = o.accounts.need(ctx);
    const to = [...new Set(v.To)];
    if (to.length === 0) return refused('Say who the letter is for.');
    const missing = to.filter((n) => !o.accounts.get(n));
    if (missing.length > 0) {
      // A few of them: the message has a length of its own.
      const more = missing.length > 5 ? ` (and ${missing.length - 5} more)` : '';
      return refused(`There is nobody here called ${missing.slice(0, 5).join(', ')}${more}.`);
    }
    if (v.Text.trim() === '') return refused('Write something first.');
    if (longer_than(v.Text, limit)) return refused(`A letter is at most ${limit} characters.`);
    often(me.Name);
    const id = letters.next_id();
    if (!letters.put(Stored_Letter.make({ Id: id, From: me.Name, To: Recipients.make(to), Subject: v.Subject.trim(), Text: v.Text, Sent: now() }))) {
      return refused('This site has as many letters as it can hold.');
    }
    const made = copies.put_all([
      Copy.make({ Key: `${id}:${me.Name}:Sent`, Letter: id, Owner: me.Name, Folder: 'Sent', Read: true }),
      ...to.map((n) => Copy.make({ Key: `${id}:${n}:Inbox`, Letter: id, Owner: n, Folder: 'Inbox', Read: false })),
    ]);
    if (!made) {
      letters.remove(id);
      return refused('This site has as many letters as it can hold.');
    }
    return done;
  });

  o.api.post('/api/mail/delete', Which, (ctx, v) => {
    const me = o.accounts.need(ctx);
    const mine = copies.all().filter((c) => c.Letter === v.Id && c.Owner === me.Name);
    if (mine.length === 0) return refused('That letter is gone.');
    copies.remove_all(mine.map((c) => c.Key));
    forget_unkept([v.Id]);
    return done;
  });

  /** Forget those of the letters IDS that nobody keeps a copy of. @param {number[]} ids */
  function forget_unkept(ids) {
    const kept = new Set(copies.all().map((c) => c.Letter));
    letters.remove_all(ids.filter((id) => !kept.has(id)));
  }

  o.accounts.when_gone((name) => {
    const theirs = copies.all().filter((c) => c.Owner === name);
    copies.remove_all(theirs.map((c) => c.Key));
    forget_unkept(theirs.map((c) => c.Letter));
    // Letters others keep no longer name their writer: whoever takes the
    // name next did not write them.
    letters.put_all(letters.all().filter((l) => l.From === name).map((l) => Stored_Letter.with(l, { From: '' })));
  });
}
