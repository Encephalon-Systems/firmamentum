// @ts-check
// Firmamentum: Ada's discipline for JavaScript. Types that refuse what
// does not belong, checked arithmetic, records that cannot gain or lose a
// field, arrays that cannot be read past their bounds, and contracts.
// No dependencies.

export { Constraint_Error, Assertion_Error, Program_Error } from './errors.js';
export { contract, assert, contracts_enabled, set_contracts } from './contracts.js';
export {
  range, modular, enumeration, real, string_type, subtype,
  Integer, Natural, Positive, Boolean, Float, String_Type,
} from './scalars.js';
export { record, array_type, list_type } from './records.js';
export { from_json, to_json } from './json.js';
export { form, text_field, number_field, date_field, choice_field, checkbox_field, Draft_Text } from './forms.js';
export { fetcher, Fetch_Error, Fetch_Failure } from './fetching.js';
export { routes, follow } from './routes.js';
export { saved, Saved_Failure } from './saved.js';
export { visible_rows, scrolling_rows } from './windows.js';
export {
  Time, Duration, Milliseconds, Interval, time_of, time_of_date, time_of_iso, iso, clock,
  add, subtract, difference, earlier, seconds, minutes, hours, days, format_time, format_ago,
} from './time.js';
export { h, component, mount, safe_url, url_or_nothing, MESSAGE_BUDGET } from './ui.js';
export { lock_builtins, builtins_locked } from './primordials.js';
