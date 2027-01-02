// What the features share.

import { Outcome, Chosen_Display } from '../../shared/types.js';
import { Refusal } from '../http.mjs';

export const done = Outcome.make({ Ok: true, Problem: '' });
/** @param {string} problem */
export const refused = (problem) => Outcome.make({ Ok: false, Problem: problem });

/** The name shown for NAME: its account's display name, or a plain word once it is gone. @param {any} accounts @param {string} name */
export function display_of(accounts, name) {
  if (name === '') return 'Someone who left';
  const account = accounts.get(name);
  return account ? shown_name(account) : 'Someone who left';
}

/** What ACCOUNT is called: its display name, or its own name if that is one nobody may choose now (blank, or misleading). @param {any} account */
export function shown_name(account) {
  return Chosen_Display.valid(account.Display) ? account.Display : account.Name;
}

/** Whether TEXT is more than MOST characters, counted as its type counts them: an emoji is one. @param {string} text @param {number} most */
export const longer_than = (text, most) => text.length > most && [...text].length > most;

/**
 * A limit on how often each account may do something: at most MOST in
 * WINDOW_MS. Kept in memory: a restart forgives.
 * @param {number} most @param {number} window_ms @param {() => number} now
 */
export function rate(most, window_ms, now) {
  /** @type {Map<string, number[]>} */
  const seen = new Map();
  /** Count one for NAME, or refuse when it has done enough. @param {string} name */
  return (name) => {
    const t = now();
    const recent = (seen.get(name) ?? []).filter((x) => x > t - window_ms);
    if (recent.length >= most) throw new Refusal('That is enough for now. Try again in a while.', 429);
    recent.push(t);
    seen.set(name, recent);
    if (seen.size > 100_000) seen.clear();
  };
}

/** A whole number from the query, or a refusal. @param {any} ctx @param {string} name @param {number} [fallback] */
export function number_in(ctx, name, fallback) {
  const v = ctx.query[name];
  if (v === undefined && fallback !== undefined) return fallback;
  if (typeof v !== 'string' || !/^[1-9][0-9]{0,8}$/.test(v)) throw new Refusal('That address is not right.', 400);
  return Number(v);
}

/** The page PAGE (from 1) of LIST, SIZE to a page. @param {any[]} list @param {number} page @param {number} size */
export function page_of(list, page, size) {
  const pages = Math.max(1, Math.ceil(list.length / size));
  if (page > pages) throw new Refusal('There is no such page.', 404);
  return { items: list.slice((page - 1) * size, page * size), pages };
}
