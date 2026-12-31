// @ts-check
// Contracts, as Ada 2012 states them: a precondition the caller must meet,
// a postcondition the subprogram promises, with the values it began with
// ('Old), and assertions in the body. Like GNAT's -gnata they can be
// switched off for speed; the type checks (types.js) cannot, as Ada's
// range checks are on unless suppressed.

import { Assertion_Error, Program_Error } from './errors.js';

let enabled = true;

/** Whether contracts are checked. */
export function contracts_enabled() {
  return enabled;
}

/**
 * Check contracts, or not. Off only where speed was measured to need it,
 * and never by input from outside.
 * @param {boolean} on
 */
export function set_contracts(on) {
  if (typeof on !== 'boolean') throw new Program_Error('set_contracts takes true or false');
  enabled = on;
}

/**
 * pragma Assert: Condition must hold here.
 * @param {boolean} condition
 * @param {string} [message]
 */
export function assert(condition, message = 'assertion failed') {
  if (!enabled) return;
  if (condition !== true) throw new Assertion_Error(message);
}

/**
 * A subprogram with its contract. pre receives the arguments; old receives
 * them too, and what it returns is kept as the values before the call;
 * post receives { result, args, old }. Each must return exactly true: a
 * contract that returns something else is a mistake, and is reported as
 * one rather than read as "truthy".
 *
 * @template {(...args: any[]) => any} F
 * @param {string} name                 for the messages
 * @param {{ pre?: (...args: any[]) => boolean,
 *           old?: (...args: any[]) => any,
 *           post?: (o: { result: any, args: any[], old: any }) => boolean }} spec
 * @param {F} body
 * @returns {F}
 */
export function contract(name, spec, body) {
  if (typeof name !== 'string' || name === '') throw new Program_Error('a contract needs a name');
  if (typeof body !== 'function') throw new Program_Error(`${name}: the body must be a function`);
  for (const key of Object.keys(spec)) {
    if (!['pre', 'old', 'post'].includes(key)) throw new Program_Error(`${name}: no contract part ${key}`);
    if (typeof spec[key] !== 'function') throw new Program_Error(`${name}: ${key} must be a function`);
  }
  const { pre, old, post } = spec;
  const checked = /** @type {F} */ (function (/** @type {any[]} */ ...args) {
    if (!enabled) return body.apply(this, args);
    if (pre) judge(pre(...args), `${name}: precondition failed`);
    const before = old ? old(...args) : undefined;
    const result = body.apply(this, args);
    if (post) judge(post({ result, args, old: before }), `${name}: postcondition failed`);
    return result;
  });
  Object.defineProperty(checked, 'name', { value: name });
  return Object.freeze(checked);
}

/**
 * @param {unknown} verdict
 * @param {string} message
 */
function judge(verdict, message) {
  if (verdict === true) return;
  if (verdict === false) throw new Assertion_Error(message);
  throw new Program_Error(`${message.replace(/ failed$/, '')} returned ${typeof verdict}, not true or false`);
}
