// @ts-check
// Forms: fields typed by Firmamentum's own types, read all or nothing.
//
// A form keeps what the user typed as a draft (text as typed, a box ticked
// or not), which is what a component's state holds; reading the draft
// gives either every field's value, each checked by its type, or a message
// for each field that is wrong. Nothing is handed on until every field
// passes: the form's submit handler is called only with a whole value.
//
//   const Signup = form('Signup', {
//     Name:  text_field(Name_Text, { label: 'Your name' }),
//     Age:   number_field(Age, { label: 'Age', optional: true }),
//     Plan:  choice_field(Plan, { label: 'Plan' }),
//     Agree: checkbox_field({ label: 'I agree to the rules', required: true }),
//   });
//
// and in a component:
//
//   messages: { Edit: Signup.Edit, Invalid: null, Submit: Signup.Value },
//   update: Edit → Signup.edit(draft, edit), Invalid → Signup.tried(draft)
//   view:   Signup.view(draft, { edit, invalid, submit })

import { Constraint_Error, Program_Error, shown } from './errors.js';
import { brand, is_type } from './brand.js';
import { record } from './records.js';
import { enumeration, string_type, Boolean as Bool } from './scalars.js';
import { Time, time_of_iso, iso } from './time.js';
import { h } from './ui.js';
import {
  freeze, own, own_keys, object_create, set_own, push_own, has_own, matches, string_slice, is_array,
  get_prototype, same, to_number, set_has, weak_set_add, weak_set_has, from_char_code, string_char_code_at,
  OBJECT_PROTOTYPE,
  is_plain, array_join } from './primordials.js';


/** What is typed in a field: any well-formed text up to 100,000 characters. */
export const Draft_Text = string_type('Draft_Text', { max: 100_000 });

// ----------------------------------------------------------------- fields

/** @type {WeakSet<object>} */
const FIELDS = new WeakSet();

const COMMON = ['label', 'hint', 'says'];
const OPTIONS = {
  text: new Set([...COMMON, 'optional', 'placeholder', 'multiline', 'input', 'autocomplete']),
  number: new Set([...COMMON, 'optional', 'placeholder', 'autocomplete']),
  date: new Set([...COMMON, 'optional']),
  choice: new Set([...COMMON, 'optional', 'labels']),
  checkbox: new Set([...COMMON, 'required']),
};
const INPUTS = new Set(['text', 'email', 'tel', 'url', 'password', 'search']);

/**
 * @param {'text' | 'number' | 'date' | 'choice' | 'checkbox'} kind
 * @param {any} type
 * @param {any} options
 */
function field(kind, type, options) {
  if (!is_plain(options)) throw new Program_Error(`a ${kind} field's options must be a plain object`);
  const keys = own_keys(options);
  for (let i = 0; i < keys.length; i++) {
    if (!set_has(OPTIONS[kind], keys[i])) throw new Program_Error(`a ${kind} field has no option ${String(keys[i])}`);
  }
  const label = own(options, 'label');
  if (typeof label !== 'string' || label === '') throw new Program_Error(`a ${kind} field needs a label`);
  for (const k of ['hint', 'says', 'placeholder', 'autocomplete']) {
    const v = own(options, k);
    if (v !== undefined && typeof v !== 'string') throw new Program_Error(`${label}: ${k} must be a string`);
  }
  for (const k of ['optional', 'multiline', 'required']) {
    const v = own(options, k);
    if (v !== undefined && typeof v !== 'boolean') throw new Program_Error(`${label}: ${k} must be true or false`);
  }
  const input = own(options, 'input') ?? 'text';
  if (!set_has(INPUTS, input)) throw new Program_Error(`${label}: no input kind ${shown(input)}`);
  const given_labels = own(options, 'labels') ?? {};
  if (!is_plain(given_labels)) throw new Program_Error(`${label}: labels must be a plain object`);
  /** @type {Record<string, string>} */
  const labels = object_create(null);
  const names = own_keys(given_labels);
  for (let i = 0; i < names.length; i++) {
    const l = names[i];
    if (typeof l !== 'string' || !type.valid(l)) throw new Program_Error(`${label}: ${String(l)} is not one of ${type.name}'s literals`);
    if (typeof given_labels[l] !== 'string') throw new Program_Error(`${label}: the label for ${l} must be a string`);
    labels[l] = given_labels[l];
  }
  const f = freeze({
    kind,
    type,
    label,
    hint: own(options, 'hint'),
    says: own(options, 'says'),
    optional: own(options, 'optional') === true,
    required: own(options, 'required') === true,
    placeholder: own(options, 'placeholder'),
    autocomplete: own(options, 'autocomplete'),
    multiline: own(options, 'multiline') === true,
    input,
    labels: freeze(labels),
  });
  weak_set_add(FIELDS, f);
  return f;
}

/**
 * A field for text of TYPE (a string type, or a subtype of one). Options:
 * label (needed), hint, says (the message when it is wrong), optional
 * (empty means null), placeholder, multiline (a textarea), input (text,
 * email, tel, url, password or search), autocomplete.
 * @param {any} type @param {Record<string, any>} options
 */
export function text_field(type, options) {
  if (!is_type(type) || type.kind !== 'string') throw new Program_Error('text_field takes a string type');
  return field('text', type, options);
}

/**
 * A field for a number of TYPE (a range or real type). Options as for
 * text, without multiline and input.
 * @param {any} type @param {Record<string, any>} options
 */
export function number_field(type, options) {
  if (!is_type(type) || (type.kind !== 'range' && type.kind !== 'real')) throw new Program_Error('number_field takes a range or real type');
  return field('number', type, options);
}

/**
 * A field for a day, its value the Time at its midnight UTC. Options:
 * label, hint, says, optional.
 * @param {Record<string, any>} options
 */
export function date_field(options) {
  return field('date', Time, options);
}

/**
 * A field choosing one literal of TYPE (an enumeration). Options: label,
 * hint, says, optional (a first choice of none), labels ({ Literal: 'what
 * the user sees' }; by default the literal).
 * @param {any} type @param {Record<string, any>} options
 */
export function choice_field(type, options) {
  if (!is_type(type) || type.kind !== 'enumeration') throw new Program_Error('choice_field takes an enumeration type');
  return field('choice', type, options);
}

/**
 * A box to tick, its value true or false. Options: label, hint, says,
 * required (it must be ticked).
 * @param {Record<string, any>} options
 */
export function checkbox_field(options) {
  return field('checkbox', Bool, options);
}

// --------------------------------------------------------------- the types

/**
 * TYPE or null: a field that may be left empty.
 * @param {any} t
 */
function or_nothing(t) {
  const type = {
    name: `${t.name}_Or_Nothing`,
    kind: 'optional',
    base: t,
    /** @param {any} v */
    check(v) {
      return v === null ? v : t.check(v);
    },
    /** @param {any} v */
    valid: (v) => v === null || t.valid(v),
    /** @param {any} v */
    image: (v) => (v === null ? 'null' : t.image(v)),
    /** @param {any} a @param {any} b */
    equal(a, b) {
      if (a === null || b === null) return a === b;
      return typeof t.equal === 'function' ? t.equal(a, b) : same(a, b);
    },
  };
  return brand(freeze(type));
}

const INTEGER_TEXT = /^[+-]?[0-9]+$/;
// Each part can match in one way only, so a long run of digits is read in
// one pass (an ambiguous pattern backtracks for ever on 100,000 of them).
const REAL_TEXT = /^[+-]?(?:[0-9]+(?:\.[0-9]*)?|\.[0-9]+)(?:[eE][+-]?[0-9]+)?$/;
const NUMBER_LONGEST = 100;
const DAY_TEXT = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
const PREFIX = /^[a-z][a-z0-9-]*$/;

/** S without the spaces, tabs and line breaks at either end. @param {string} s */
function trimmed(s) {
  let first = 0;
  let last = s.length;
  const space = (/** @type {string} */ c) => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f';
  while (first < last && space(s[first])) first++;
  while (last > first && space(s[last - 1])) last--;
  return string_slice(s, first, last);
}

/** Why a type refused V, without its name in front. @param {any} type @param {any} v */
function reason(type, v) {
  let m = '';
  try {
    type.check(v);
  } catch (e) {
    m = /** @type {Error} */ (e).message;
  }
  const lead = `${type.name}: `;
  return string_slice(m, lead.length);   //  each of Firmamentum's types begins its message so
}

/**
 * Field F's value from what was typed, or the message saying why not.
 * @param {any} f
 * @param {any} typed
 * @returns {{ ok: true, value: any } | { ok: false, message: string }}
 */
function read_field(f, typed) {
  const wrong = (/** @type {string} */ why) => ({ ok: /** @type {false} */ (false), message: f.says ?? `${f.label}: ${why}` });
  if (f.kind === 'checkbox') {
    if (f.required && typed !== true) return wrong('it must be ticked');
    return { ok: true, value: typed };
  }
  const s = f.kind === 'text' ? typed : trimmed(typed);
  if ((f.kind === 'text' ? trimmed(s) : s) === '') {
    if (f.optional) return { ok: true, value: null };
    return wrong('it is needed');
  }
  /** @type {any} */
  let v;
  if (f.kind === 'text' || f.kind === 'choice') {
    v = s;
  } else if (f.kind === 'number') {
    if (s.length > NUMBER_LONGEST) return wrong(`more than ${NUMBER_LONGEST} characters is no number`);
    if (!matches(f.type.kind === 'range' ? INTEGER_TEXT : REAL_TEXT, s)) {
      return wrong(f.type.kind === 'range' ? `${shown(s)} is not a whole number` : `${shown(s)} is not a number`);
    }
    v = to_number(s) + 0;   //  -0 is 0
  } else {
    if (!matches(DAY_TEXT, s)) return wrong(`${shown(s)} is not a day (YYYY-MM-DD)`);
    try {
      v = time_of_iso(`${s}T00:00:00Z`);
    } catch (e) {
      return wrong(`${shown(s)} is not a day`);
    }
  }
  if (!f.type.valid(v)) return wrong(reason(f.type, v));
  return { ok: true, value: v };
}

/** The draft's text for value V of field F. @param {any} f @param {any} v */
function draft_of(f, v) {
  if (f.kind === 'checkbox') return v;
  if (v === null) return '';
  if (f.kind === 'number') return '' + v;
  if (f.kind === 'date') return string_slice(iso(v), 0, 10);
  return v;
}

// ------------------------------------------------------------------- forms

/**
 * A form: its fields, each made by text_field, number_field, date_field,
 * choice_field or checkbox_field, by name (an Ada identifier). Gives:
 *   Value   the record type of a whole, checked value
 *   Draft   the record type of what is typed (for a component's state)
 *   Edit    the record type of one change to a draft (a message's payload)
 *   empty(values?)      a draft, empty or holding VALUES (some or all)
 *   edit(draft, edit)   the draft with one field changed
 *   tried(draft)        the draft after a refused submit: its messages show
 *   read(draft)         { ok: true, value } or { ok: false, errors }
 *   view(draft, { edit, invalid, submit }, options?)   the form, drawn
 * @param {string} name
 * @param {Record<string, any>} fields
 */
export function form(name, fields) {
  if (!is_plain(fields)) throw new Program_Error(`${name}: the fields must be a plain object`);
  const names = own_keys(fields);
  if (names.length === 0) throw new Program_Error(`${name}: a form needs a field`);
  /** @type {{ name: string, f: any }[]} */
  const list = [];
  /** @type {Record<string, any>} */
  const value_fields = object_create(null);
  /** @type {Record<string, any>} */
  const text_fields = object_create(null);
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    const f = fields[/** @type {string} */ (n)];
    if (typeof n !== 'string' || !weak_set_has(FIELDS, f)) throw new Program_Error(`${name}.${String(n)}: not a field (use text_field, number_field, ...)`);
    push_own(list, freeze({ name: n, f }));
    value_fields[n] = f.optional ? or_nothing(f.type) : f.type;
    text_fields[n] = f.kind === 'checkbox' ? Bool : Draft_Text;
  }
  const Value = record(`${name}_Value`, { ...value_fields });
  const Texts = record(`${name}_Texts`, { ...text_fields });
  const Draft = record(`${name}_Draft`, { Texts, Tried: Bool });
  /** @type {string[]} */
  const literals = [];
  for (let i = 0; i < list.length; i++) push_own(literals, list[i].name);
  const Field_Name = enumeration(`${name}_Field`, literals);
  const Edit = record(`${name}_Edit`, {
    Field: Field_Name,
    Text: { type: Draft_Text, default: '' },
    Ticked: { type: Bool, default: false },
  });

  /** @param {Record<string, any>} [values] */
  function empty(values = {}) {
    if (!is_plain(values)) throw new Program_Error(`${name}: the values must be a plain object`);
    const given = own_keys(values);
    for (let i = 0; i < given.length; i++) {
      const k = given[i];
      if (typeof k !== 'string' || !Field_Name.valid(k)) throw new Constraint_Error(`${name}: no field ${String(k)}`);
      Value.field_type(k).check(values[k]);
    }
    /** @type {Record<string, any>} */
    const texts = object_create(null);
    for (let i = 0; i < list.length; i++) {
      const { name: n, f } = list[i];
      texts[n] = has_own(values, n) ? draft_of(f, values[n]) : f.kind === 'checkbox' ? false : '';
    }
    return Draft.make({ Texts: Texts.make(texts), Tried: false });
  }

  /** @param {any} draft @param {any} e */
  function edit(draft, e) {
    Draft.check(draft);
    Edit.check(e);
    const f = /** @type {any} */ (fields)[e.Field];
    const changed = object_create(null);
    set_own(changed, e.Field, f.kind === 'checkbox' ? e.Ticked : e.Text);
    return Draft.make({ Texts: Texts.with(draft.Texts, changed), Tried: draft.Tried });
  }

  /** @param {any} draft */
  function tried(draft) {
    return Draft.with(draft, { Tried: true });
  }

  /** @param {any} draft */
  function read(draft) {
    Draft.check(draft);
    /** @type {Record<string, any>} */
    const values = object_create(null);
    /** @type {Record<string, string>} */
    const errors = object_create(null);
    let ok = true;
    for (let i = 0; i < list.length; i++) {
      const { name: n, f } = list[i];
      const r = read_field(f, draft.Texts[n]);
      if (r.ok) {
        values[n] = r.value;
      } else {
        errors[n] = r.message;
        ok = false;
      }
    }
    return ok ? freeze({ ok: true, value: Value.make(values) }) : freeze({ ok: false, errors: freeze(errors) });
  }

  /**
   * @param {any} draft
   * @param {{ edit: (e: any) => void, invalid: () => void, submit: (v: any) => void }} handlers
   * @param {{ submit_label?: string, id?: string, busy?: boolean }} [options]
   */
  function view(draft, handlers, options = {}) {
    Draft.check(draft);
    if (!is_plain(handlers)) throw new Program_Error(`${name}.view: the handlers must be a plain object`);
    const on_edit = own(handlers, 'edit');
    const on_invalid = own(handlers, 'invalid');
    const on_submit = own(handlers, 'submit');
    for (const [k, fn] of [['edit', on_edit], ['invalid', on_invalid], ['submit', on_submit]]) {
      if (typeof fn !== 'function') throw new Program_Error(`${name}.view: handlers.${k} must be a function`);
    }
    if (!is_plain(options)) throw new Program_Error(`${name}.view: the options must be a plain object`);
    const option_names = own_keys(options);
    for (let i = 0; i < option_names.length; i++) {
      if (!set_has(VIEW_OPTIONS, option_names[i])) throw new Program_Error(`${name}.view: no option ${String(option_names[i])}`);
    }
    const submit_label = own(options, 'submit_label') ?? 'Send';
    const prefix = own(options, 'id') ?? to_id(name);
    const busy = own(options, 'busy') ?? false;
    if (typeof submit_label !== 'string' || submit_label === '') throw new Program_Error(`${name}.view: submit_label must be some text`);
    if (typeof prefix !== 'string' || !matches(PREFIX, prefix)) throw new Program_Error(`${name}.view: the id ${shown(prefix)} must be lower case letters, digits and hyphens`);
    if (typeof busy !== 'boolean') throw new Program_Error(`${name}.view: busy must be true or false`);
    const result = read(draft);
    const errors = result.ok ? null : result.errors;
    /** @type {any[]} */
    const parts = [];
    for (let i = 0; i < list.length; i++) {
      const { name: n, f } = list[i];
      const message = draft.Tried && errors !== null && has_own(errors, n) ? errors[n] : null;
      push_own(parts, field_view(f, n, `${prefix}-${to_id(n)}`, draft.Texts[n], message, (/** @type {any} */ e) => on_edit(Edit.make(e)), busy));
    }
    push_own(parts, h('button', { type: 'submit', disabled: busy }, submit_label));
    return h('form', {
      class: 'form',
      id: prefix,
      novalidate: true,
      'aria-busy': busy ? 'true' : false,
      on_submit: (/** @type {any} */ event) => {
        event.preventDefault();
        if (busy) return;   //  one at a time: not again while the last is being sent
        const r = read(draft);
        if (r.ok) on_submit(r.value);
        else on_invalid();
      },
    }, parts);
  }

  return freeze({ name, kind: 'form', Value, Draft, Edit, Field: Field_Name, empty, edit, tried, read, view });
}

const VIEW_OPTIONS = new Set(['submit_label', 'id', 'busy']);

/** A name as part of an id: Signup_Form is signup-form. @param {string} s */
function to_id(s) {
  let out = '';
  for (let i = 0; s[i] !== undefined; i++) {
    const c = s[i];
    out += c === '_' ? '-' : c >= 'A' && c <= 'Z' ? from_char_code(string_char_code_at(c, 0) + 32) : c;
  }
  return out;
}

/** The text an input event's field holds. @param {any} event */
function typed(event) {
  const v = event?.target?.value;
  return typeof v === 'string' ? v : '';
}

/**
 * One field: its label, its control, its hint and (after a refused submit)
 * its message, joined for a screen reader by aria-describedby.
 * @param {any} f
 * @param {string} n
 * @param {string} id
 * @param {any} text
 * @param {string | null} message
 * @param {(e: any) => void} edit
 * @param {boolean} busy
 */
function field_view(f, n, id, text, message, edit, busy) {
  const described = [];
  if (f.hint !== undefined) described.push(`${id}-hint`);
  if (message !== null) described.push(`${id}-error`);
  const common = {
    id,
    name: n,
    disabled: busy,
    'aria-invalid': message !== null ? 'true' : false,
    'aria-describedby': described.length > 0 ? array_join(described, ' ') : false,
    'aria-required': (f.kind === 'checkbox' ? f.required : !f.optional) ? 'true' : false,
  };
  /** @type {any} */
  let control;
  if (f.kind === 'checkbox') {
    control = h('input', { ...common, type: 'checkbox', checked: text, on_change: (/** @type {any} */ e) => edit({ Field: n, Ticked: e?.target?.checked === true }) });
  } else if (f.kind === 'choice') {
    const options = [];
    if (f.optional || text === '') options.push(h('option', { value: '', selected: text === '' }, f.optional ? '(none)' : '(choose one)'));
    const literals = f.type.literals;
    for (let i = 0; i < literals.length; i++) {
      const l = literals[i];
      options.push(h('option', { value: l, selected: l === text }, f.labels[l] ?? l));
    }
    control = h('select', { ...common, on_change: (/** @type {any} */ e) => edit({ Field: n, Text: typed(e) }) }, options);
  } else {
    const attrs = {
      ...common,
      value: text,
      placeholder: f.placeholder ?? false,
      autocomplete: f.autocomplete ?? false,
      on_input: (/** @type {any} */ e) => edit({ Field: n, Text: typed(e) }),
    };
    if (f.kind === 'text' && f.multiline) control = h('textarea', attrs);
    else if (f.kind === 'text') control = h('input', { ...attrs, type: f.input });
    else if (f.kind === 'number') control = h('input', { ...attrs, type: 'text', inputmode: f.type.kind === 'range' ? 'numeric' : 'decimal' });
    else control = h('input', { ...attrs, type: 'date' });
  }
  const label = h('label', { for: id }, f.label);
  return h('div', { class: message !== null ? 'field invalid' : 'field' },
    f.kind === 'checkbox' ? [control, ' ', label] : [label, control],
    f.hint !== undefined ? h('p', { id: `${id}-hint`, class: 'field-hint' }, f.hint) : null,
    message !== null ? h('p', { id: `${id}-error`, class: 'field-error', role: 'alert' }, message) : null);
}
