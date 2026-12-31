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
export { h, component, mount, safe_url, url_or_nothing } from './ui.js';
