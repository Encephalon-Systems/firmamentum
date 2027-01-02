// Accounts and sessions.
//
// - A password is kept only as an scrypt hash with its own random salt,
//   compared in constant time. Signing in to a name that does not exist
//   costs the same as to one that does, so timing tells nobody which
//   names are taken.
// - A session is 32 random bytes, sent as a cookie that scripts cannot read
//   (HttpOnly) and that other sites cannot make the browser send
//   (SameSite=Strict). The server keeps only a hash of it, so a copy of the
//   data folder signs nobody in.
// - Failed sign-ins are limited, in a quarter of an hour: 5 for a name from
//   one address, 30 from one address, and 100 for a name from anywhere. So
//   one stranger cannot keep a name's owner out, and many together still
//   cannot guess on. A try counts from when it begins, so many at once
//   are no way round it.
// - So are wrong passwords given by someone signed in, to change the
//   password or delete the account: 5 for a session. By session, not name:
//   whoever holds a stolen one cannot keep the owner from changing the
//   password in another browser.
// - One address may make 50 accounts a day.
// - An admin can stop an account: it is signed out, and cannot sign in.
// - Hashing takes a while, and other requests go on meanwhile: whatever was
//   read before it is read again after it.
// - An account has at most ten sessions; signing in once more ends the
//   oldest. So no one can fill the site with sessions.
// - Nobody can join under a name site.json lists in Admins: such an account
//   is made on the server itself (make_admin.mjs).

import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { record, string_type, Boolean, Time, clock, add, earlier, days } from '../firmamentum/index.js';
import { Name, Display, Me, Nothing, Sign_Up, Sign_In, New_Password, New_Display, Confirm, Outcome, Password, Stop_Account, Allow_Account } from '../shared/types.js';
import { Refusal, drop_oldest } from './http.mjs';
import { shown_name } from './features/common.mjs';

const Hex = string_type('Hex', { max: 256, pattern: /[0-9a-f]*/ });
export const Account = record('Account', {
  Name,
  Display,
  About: { type: string_type('Stored_About', { max: 300 }), default: '' },
  Salt: Hex,
  Hash: Hex,
  Joined: Time,
  Stopped: { type: Boolean, default: false },   //  by an admin: it cannot sign in
});
const Session = record('Session', { Key: Hex, Name, Expires: Time });

const SCRYPT = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const SESSION_DAYS = 30;
const SESSIONS_EACH = 10;
const QUARTER_HOUR = 15 * 60_000;
const DAY = 86_400_000;
const JOINS_A_DAY = 50;
const WAIT = 'Too many tries. Wait a quarter of an hour.';

/** The scrypt hash of PASSWORD with SALT, as hex. @param {string} password @param {string} salt */
function hash_of(password, salt) {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFC'), Buffer.from(salt, 'hex'), 64, SCRYPT, (e, key) => (e ? reject(e) : resolve(key.toString('hex'))));
  });
}

/** @param {string} token */
const key_of = (token) => createHash('sha256').update(token).digest('hex');

/**
 * Accounts over STORE, for a site whose settings are SITE.
 * @param {any} store @param {any} site @param {{ now?: () => any }} [options]
 */
export function accounts(store, site, options = {}) {
  const now = options.now ?? (() => clock());
  const people = store.collection('accounts', Account, { max: site.Max_Accounts, key: 'Name' });
  const sessions = store.collection('sessions', Session, { max: site.Max_Accounts * SESSIONS_EACH, key: 'Key' });
  /** @type {((name: string, taken_down: boolean) => void)[]} */
  const on_gone = [];
  /** @type {Map<string, { count: number, until: number }>} */
  const failures = new Map();
  const dummy_salt = randomBytes(16).toString('hex');

  /** Whether KEY has failed too often lately; with MORE, count one more, forgotten WINDOW milliseconds after the first. @param {string} k @param {number} most @param {boolean} more @param {number} [window] */
  function too_many(k, most, more, window = QUARTER_HOUR) {
    const t = now().Milliseconds;
    let f = failures.get(k);
    if (f && f.until <= t) f = undefined;
    if (more) {
      f = f ? { count: f.count + 1, until: f.until } : { count: 1, until: t + window };
      failures.set(k, f);
      drop_oldest(failures, 100_000);   //  a flood: forget the first, rather than run out of memory
    }
    return (f?.count ?? 0) >= most;
  }

  /** Take back one counted against KEY: it was no failure. @param {string} k */
  function forgive(k) {
    const f = failures.get(k);
    if (f) failures.set(k, { count: Math.max(0, f.count - 1), until: f.until });
  }

  /** ACCOUNT as it is now, if it is still there with the same password; else undefined. @param {any} account */
  function still(account) {
    const a = people.get(account.Name);
    return a && a.Salt === account.Salt && a.Hash === account.Hash ? a : undefined;
  }

  /** The account signed in by the request's cookie, or null. @param {string | undefined} token */
  function from_cookie(token) {
    if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
    const s = sessions.get(key_of(token));
    if (!s) return null;
    if (earlier(s.Expires, now())) {
      sessions.remove(s.Key);
      return null;
    }
    const account = people.get(s.Name);
    return account && !account.Stopped ? account : null;
  }

  /** @param {any} account */
  const me_of = (account) => (account === null
    ? Me.make({ Signed_In: false, Name: '', Display: '', Admin: false })
    : Me.make({ Signed_In: true, Name: account.Name, Display: shown_name(account), Admin: is_admin(account) }));
  /** @param {any} account */
  const is_admin = (account) => account !== null && site.Admins.includes(account.Name);

  /** Start a session for NAME: the cookie's value. @param {string} name */
  function start(name) {
    const token = randomBytes(32).toString('base64url');
    const t = now();
    const mine = [];
    const over = [];
    for (const s of sessions.all()) {
      if (earlier(s.Expires, t) || !people.get(s.Name)) over.push(s);
      else if (s.Name === name) mine.push(s);
    }
    mine.sort((a, b) => b.Expires.Milliseconds - a.Expires.Milliseconds);
    sessions.remove_all([...over, ...mine.slice(SESSIONS_EACH - 1)].map((s) => s.Key));
    sessions.put(Session.make({ Key: key_of(token), Name: name, Expires: add(t, days(SESSION_DAYS)) }));
    return token;
  }
  /** End every session of NAME. @param {string} name */
  function end_all(name) {
    sessions.remove_all(sessions.all().filter((s) => s.Name === name).map((s) => s.Key));
  }

  const done = Outcome.make({ Ok: true, Problem: '' });
  /** @param {string} problem */
  const refused = (problem) => Outcome.make({ Ok: false, Problem: problem });

  /** @param {any} api */
  function install(api) {
    api.get('/api/account/me', Me, (ctx) => me_of(ctx.me));

    api.post('/api/account/signup', Sign_Up, async (ctx, v) => {
      if (!site.Open_Sign_Up) return refused('This site is not taking new accounts.');
      if (site.Admins.includes(v.Name)) return refused('That name is kept for whoever runs this site. Try another.');
      if (too_many(`ip:${ctx.ip}`, 30, false)) return refused(WAIT);
      if (people.get(v.Name)) {
        too_many(`ip:${ctx.ip}`, 30, true);
        return refused('That name is taken. Try another.');
      }
      if (v.Password.toLowerCase().includes(v.Name)) return refused('The password must not contain the name.');
      const joins = `join:${ctx.network}`;
      if (too_many(joins, JOINS_A_DAY, false)) return refused('Too many accounts were made from your address today. Try again tomorrow.');
      too_many(joins, JOINS_A_DAY, true, DAY);   //  from when it begins; given back if none is made
      const salt = randomBytes(16).toString('hex');
      const account = Account.make({ Name: v.Name, Display: v.Display, Salt: salt, Hash: await hash_of(v.Password, salt), Joined: now() });
      const taken = people.get(v.Name) !== undefined;   //  while hashing
      if (taken || !people.put(account)) {
        forgive(joins);
        return refused(taken ? 'That name is taken. Try another.' : 'This site has as many accounts as it can hold.');
      }
      end_all(v.Name);   //  none should be left from an earlier account of the name; if one is, it is not theirs
      ctx.set_session(start(v.Name));
      return done;
    });

    api.post('/api/account/login', Sign_In, async (ctx, v) => {
      /** @type {[string, number][]} */
      const limits = [[`name:${v.Name} ${ctx.ip}`, 5], [`ip:${ctx.ip}`, 30], [`name:${v.Name}`, 100]];
      if (limits.some(([k, most]) => too_many(k, most, false))) return refused(WAIT);
      for (const [k, most] of limits) too_many(k, most, true);
      const account = people.get(v.Name);
      const hash = await hash_of(v.Password, account ? account.Salt : dummy_salt);
      const right = account !== undefined && timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(account.Hash, 'hex'));
      // Deleted, or given another password, while hashing: that one is no longer right.
      if (!right || !still(account)) return refused('That name and password do not match.');
      for (const [k] of limits) forgive(k);
      failures.delete(limits[0][0]);
      if (people.get(v.Name).Stopped) return refused('This account was stopped by an admin.');
      ctx.set_session(start(account.Name));
      return done;
    });

    api.post('/api/account/logout', Nothing, (ctx) => {
      if (ctx.token) sessions.remove(key_of(ctx.token));
      ctx.set_session(null);
      return done;
    });

    api.post('/api/account/display', New_Display, (ctx, v) => {
      const me = need(ctx);
      people.put(Account.with(me, { Display: v.Display }));
      return done;
    });

    api.post('/api/account/password', New_Password, async (ctx, v) => {
      const me = need(ctx);
      if (!(await proves(ctx, me, v.Old))) return refused('The present password is not right.');
      if (v.New.toLowerCase().includes(me.Name)) return refused('The password must not contain the name.');
      const salt = randomBytes(16).toString('hex');
      const hash = await hash_of(v.New, salt);
      const present = still(me);   //  deleted or changed while hashing?
      if (!present) return refused('The present password is not right.');
      people.put(Account.with(present, { Salt: salt, Hash: hash }));
      end_all(me.Name);            //  every other browser is signed out
      ctx.set_session(start(me.Name));
      return done;
    });

    api.post('/api/account/delete', Confirm, async (ctx, v) => {
      const me = need(ctx);
      if (!(await proves(ctx, me, v.Password)) || !still(me)) return refused('The password is not right.');
      end_all(me.Name);
      people.remove(me.Name);
      for (const f of on_gone) f(me.Name, false);
      ctx.set_session(null);
      return done;
    });

    /** The account NAME, for an admin to stop or let back. @param {any} ctx @param {string} name */
    const other = (ctx, name) => {
      if (!is_admin(need(ctx))) throw new Refusal('Only an admin may do that.');
      const account = people.get(name);
      if (!account) throw new Refusal('There is nobody by that name.');
      if (is_admin(account)) throw new Refusal('An admin cannot be stopped. Take the name out of Admins in site.json first.');
      return account;
    };

    api.post('/api/account/stop', Stop_Account, (ctx, v) => {
      const account = other(ctx, v.Name);
      people.put(Account.with(account, { Stopped: true, ...(v.Take_Down ? { About: '', Display: account.Name } : {}) }));
      end_all(account.Name);
      if (v.Take_Down) for (const f of on_gone) f(account.Name, true);
      return done;
    });

    api.post('/api/account/allow', Allow_Account, (ctx, v) => {
      people.put(Account.with(other(ctx, v.Name), { Stopped: false }));
      return done;
    });
  }

  /**
   * Whether PASSWORD is that of ACCOUNT, which the request is signed in to;
   * a refusal when its session has been wrong too often.
   * @param {any} ctx @param {any} account @param {string} password
   */
  async function proves(ctx, account, password) {
    const tries = `session:${key_of(ctx.token)}`;
    if (too_many(tries, 5, false)) throw new Refusal(WAIT);
    too_many(tries, 5, true);
    const hash = await hash_of(password, account.Salt);
    const right = timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(account.Hash, 'hex'));
    if (right) failures.delete(tries);
    return right;
  }

  /**
   * Make the account of the admin NAME (one site.json lists), or give the
   * one there PASSWORD and sign it out everywhere. For whoever runs the
   * server: no request reaches it. Gives whether the account is new.
   * @param {string} name @param {string} password
   */
  async function make_admin(name, password) {
    if (!site.Admins.includes(name)) throw new Error(`${name} is not in the Admins of site.json. Put it there first.`);
    if (!Password.valid(password)) throw new Error('The password must be 10 to 200 characters.');
    if (password.toLowerCase().includes(name)) throw new Error('The password must not contain the name.');
    const salt = randomBytes(16).toString('hex');
    const hash = await hash_of(password, salt);
    const there = people.get(name);
    const account = there
      ? Account.with(there, { Salt: salt, Hash: hash, Stopped: false })
      : Account.make({ Name: name, Display: name, Salt: salt, Hash: hash, Joined: now() });
    if (!people.put(account)) throw new Error('This site has as many accounts as it can hold.');
    end_all(name);
    return there === undefined;
  }

  /** The signed-in account, or a refusal saying to sign in. @param {any} ctx */
  function need(ctx) {
    if (ctx.me === null) throw new Refusal('Sign in first.');
    return ctx.me;
  }

  return Object.freeze({
    install,
    from_cookie,
    need,
    is_admin,
    make_admin,
    /** @param {string} name */
    get: (name) => people.get(name),
    /** @param {any} account */
    put: (account) => people.put(account),
    /**
     * Call F with a name when its account is deleted, or an admin takes down
     * all it wrote (then true as well). @param {(name: string, taken_down: boolean) => void} f
     */
    when_gone: (f) => on_gone.push(f),
  });
}

