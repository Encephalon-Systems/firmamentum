import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, record, range, real, enumeration, string_type, subtype, Natural, Integer, Float,
  form, text_field, number_field, date_field, choice_field, checkbox_field, Draft_Text, component, h, time_of_iso,
  to_json, from_json,
} from '../src/index.js';
import { render } from '../src/testing.js';

const Name = string_type('Person_Name', { min: 1, max: 20 });
const Age = range('Age', 13, 120);
const Height = real('Height', 0.5, 2.5);
const Plan = enumeration('Plan', ['Free', 'Paid']);

const Signup = form('Signup', {
  Name: text_field(Name, { label: 'Your name', autocomplete: 'name', placeholder: 'Ann' }),
  Note: text_field(string_type('Note', { max: 200 }), { label: 'A note', optional: true, multiline: true }),
  Mail: text_field(string_type('Mail', { pattern: /[^@ ]+@[^@ ]+/ }), { label: 'E-mail', input: 'email', says: 'Give an e-mail address' }),
  Age: number_field(Age, { label: 'Age', optional: true, hint: 'From 13' }),
  Height: number_field(Height, { label: 'Height' }),
  Plan: choice_field(Plan, { label: 'Plan', labels: { Paid: 'Paid (£2)' } }),
  Shelf: choice_field(Plan, { label: 'Shelf', optional: true }),
  Born: date_field({ label: 'Born', optional: true }),
  Agree: checkbox_field({ label: 'I agree', required: true }),
  News: checkbox_field({ label: 'Send news' }),
});

/** @param {any} d @param {string} f @param {string} t */
const typed = (d, f, t) => Signup.edit(d, Signup.Edit.make({ Field: f, Text: t }));
const filled = () => {
  let d = Signup.empty();
  d = typed(d, 'Name', 'Ann');
  d = typed(d, 'Mail', 'ann@example.org');
  d = typed(d, 'Height', '1.7');
  d = typed(d, 'Plan', 'Paid');
  return Signup.edit(d, Signup.Edit.make({ Field: 'Agree', Ticked: true }));
};

test('a form reads all or nothing', () => {
  const empty = Signup.read(Signup.empty());
  A.equal(empty.ok, false);
  A.deepEqual({ ...empty.errors }, {
    Name: 'Your name: it is needed',
    Mail: 'Give an e-mail address',
    Height: 'Height: it is needed',
    Plan: 'Plan: it is needed',
    Agree: 'I agree: it must be ticked',
  });
  A.ok(Object.isFrozen(empty) && Object.isFrozen(empty.errors));
  const r = Signup.read(filled());
  A.equal(r.ok, true);
  A.deepEqual({ ...r.value }, {
    Name: 'Ann', Note: null, Mail: 'ann@example.org', Age: null, Height: 1.7, Plan: 'Paid', Shelf: null,
    Born: null, Agree: true, News: false,
  });
  A.ok(Signup.Value.valid(r.value));
});

test('each kind of field, right and wrong', () => {
  const one = (/** @type {string} */ f, /** @type {string} */ t) => {
    const r = Signup.read(typed(filled(), f, t));
    return r.ok ? r.value[f] : r.errors[f];
  };
  A.equal(one('Name', ' Ann '), ' Ann ', 'text is kept as typed');
  A.equal(one('Name', '   '), 'Your name: it is needed', 'only spaces is empty');
  A.equal(one('Name', 'x'.repeat(21)), 'Your name: longer than 20 characters');
  A.equal(one('Note', ''), null);
  A.equal(one('Note', 'Hello'), 'Hello');
  A.equal(one('Mail', 'nope'), 'Give an e-mail address');
  A.equal(one('Age', ' 30 '), 30, 'numbers are trimmed');
  A.equal(one('Age', '+30'), 30);
  A.equal(one('Age', '200'), 'Age: 200 is outside 13 .. 120');
  A.equal(one('Age', '3.5'), 'Age: "3.5" is not a whole number');
  A.equal(one('Age', '1e2'), 'Age: "1e2" is not a whole number');
  A.equal(one('Age', '\t'), null);
  A.equal(one('Height', '.5'), 0.5);
  A.equal(one('Height', '2.'), 2);
  A.equal(one('Height', '1e0'), 1);
  A.equal(one('Height', '-1.5E1'), 'Height: -15 is outside 0.5 .. 2.5');
  A.equal(one('Height', '1.2.3'), 'Height: "1.2.3" is not a number');
  A.equal(one('Height', 'Infinity'), 'Height: "Infinity" is not a number');
  A.equal(one('Plan', 'Free'), 'Free');
  A.equal(one('Plan', 'Gold'), 'Plan: "Gold" is not one of its literals');
  A.equal(one('Shelf', ''), null);
  A.equal(one('Born', '2001-02-03').Milliseconds, time_of_iso('2001-02-03T00:00:00Z').Milliseconds);
  A.equal(one('Born', '2001-02-30'), 'Born: "2001-02-30" is not a day');
  A.equal(one('Born', '3 May'), 'Born: "3 May" is not a day (YYYY-MM-DD)');
  const not_ticked = Signup.read(Signup.edit(filled(), Signup.Edit.make({ Field: 'Agree', Ticked: false })));
  A.equal(not_ticked.errors.Agree, 'I agree: it must be ticked');
  A.equal(Signup.read(Signup.edit(filled(), Signup.Edit.make({ Field: 'News', Ticked: true }))).value.News, true);
});

test('a draft can begin from values, and they come back out', () => {
  const value = Signup.read(typed(typed(typed(filled(), 'Age', '40'), 'Born', '1999-12-31'), 'Shelf', 'Free')).value;
  const back = Signup.read(Signup.empty({ ...value }));
  A.ok(back.ok);
  A.ok(Signup.Value.equal(back.value, value));
  A.equal(Signup.empty({ Age: 40 }).Texts.Age, '40');
  A.equal(Signup.empty({ Born: time_of_iso('1999-12-31T00:00:00Z') }).Texts.Born, '1999-12-31');
  A.equal(Signup.empty({ Agree: true }).Texts.Agree, true);
  A.equal(Signup.empty({ Age: null }).Texts.Age, '');
  A.throws(() => Signup.empty({ Age: 5 }), Constraint_Error);
  A.throws(() => Signup.empty({ Nope: 1 }), /Signup: no field Nope/);
  A.throws(() => Signup.empty([]), Program_Error);
  // The value goes to a server and back as itself.
  A.ok(Signup.Value.equal(from_json(Signup.Value, JSON.parse(to_json(Signup.Value, value))), value));
});

test('drafts and edits are checked', () => {
  A.throws(() => Signup.edit({}, Signup.Edit.make({ Field: 'Name', Text: 'a' })), Constraint_Error);
  A.throws(() => Signup.edit(Signup.empty(), { Field: 'Name', Text: 'a' }), Constraint_Error);
  A.throws(() => Signup.Edit.make({ Field: 'Nope' }), Constraint_Error);
  A.throws(() => Signup.read({ Texts: {}, Tried: false }), Constraint_Error);
  A.equal(Signup.tried(Signup.empty()).Tried, true);
  A.equal(Draft_Text.valid('x'.repeat(100_000)), true);
  A.equal(Draft_Text.valid('x'.repeat(100_001)), false);
  A.equal(Signup.Field.literals.length, 10);
});

test('fields and forms refuse what is not declared', () => {
  const T = string_type('T');
  A.throws(() => text_field(Natural, { label: 'x' }), /text_field takes a string type/);
  A.throws(() => text_field({ kind: 'string' }, { label: 'x' }), /text_field takes a string type/);
  A.throws(() => number_field(T, { label: 'x' }), /number_field takes a range or real type/);
  A.throws(() => number_field(null, { label: 'x' }), /number_field/);
  A.throws(() => choice_field(T, { label: 'x' }), /choice_field takes an enumeration type/);
  A.throws(() => choice_field(undefined, { label: 'x' }), /choice_field/);
  A.throws(() => text_field(T, null), /options must be a plain object/);
  A.throws(() => text_field(T, { label: 'x', nope: 1 }), /a text field has no option nope/);
  A.throws(() => number_field(Natural, { label: 'x', multiline: true }), /a number field has no option multiline/);
  A.throws(() => checkbox_field({ label: 'x', optional: true }), /a checkbox field has no option optional/);
  A.throws(() => date_field({ label: 'x', required: true }), /a date field has no option required/);
  A.throws(() => text_field(T, {}), /a text field needs a label/);
  A.throws(() => text_field(T, { label: '' }), /needs a label/);
  A.throws(() => text_field(T, { label: 3 }), /needs a label/);
  for (const k of ['hint', 'says', 'placeholder', 'autocomplete']) {
    A.throws(() => text_field(T, { label: 'x', [k]: 1 }), new RegExp(`x: ${k} must be a string`));
  }
  for (const k of ['optional', 'multiline']) {
    A.throws(() => text_field(T, { label: 'x', [k]: 'yes' }), new RegExp(`x: ${k} must be true or false`));
  }
  A.throws(() => checkbox_field({ label: 'x', required: 1 }), /x: required must be true or false/);
  A.throws(() => text_field(T, { label: 'x', input: 'file' }), /no input kind "file"/);
  A.throws(() => choice_field(Plan, { label: 'x', labels: [] }), /labels must be a plain object/);
  A.throws(() => choice_field(Plan, { label: 'x', labels: { Gold: 'g' } }), /Gold is not one of Plan's literals/);
  A.throws(() => choice_field(Plan, { label: 'x', labels: { Free: 1 } }), /the label for Free must be a string/);
  A.throws(() => choice_field(Plan, { label: 'x', labels: { [Symbol('s')]: 'g' } }), /is not one of Plan's literals/);
  const proto = Object.create({ label: 'inherited' });
  A.throws(() => text_field(T, proto), /options must be a plain object/);
  A.throws(() => form('F', []), /the fields must be a plain object/);
  A.throws(() => form('F', {}), /a form needs a field/);
  A.throws(() => form('F', { A: { kind: 'text', type: T, label: 'x' } }), /F.A: not a field/);
  A.throws(() => form('F', { [Symbol('s')]: text_field(T, { label: 'x' }) }), /not a field/);
  A.throws(() => form('F', { 'not-ada': text_field(T, { label: 'x' }) }), Program_Error);
  // A subtype of a string type is a string type.
  const Short = subtype('Short', T, (s) => s.length < 3, 'is short');
  A.equal(form('G', { S: text_field(Short, { label: 'S' }) }).read(form('G', { S: text_field(Short, { label: 'S' }) }).empty()).ok, false);
  const Ok = form('Ok', { N: number_field(Integer, { label: 'N' }), F: number_field(Float, { label: 'F' }) });
  A.equal(Ok.read(Ok.edit(Ok.edit(Ok.empty(), Ok.Edit.make({ Field: 'N', Text: '-7' })), Ok.Edit.make({ Field: 'F', Text: '-0.25' }))).value.F, -0.25);
});

// ---------------------------------------------------------------- the page

const State = record('Signup_State', { Draft: Signup.Draft, Sent: Natural, Busy: { type: enumeration('Yes_No', ['No', 'Yes']), default: 'No' } });
/** @type {any[]} */
const sent = [];
const Page = component('Signup_Page', {
  props: record('Signup_Props', {}),
  state: State,
  init: () => State.make({ Draft: Signup.empty(), Sent: 0 }),
  messages: { Edit: Signup.Edit, Invalid: null, Submit: Signup.Value, Busy: null },
  update(s, m, p) {
    if (m === 'Edit') return State.with(s, { Draft: Signup.edit(s.Draft, p) });
    if (m === 'Invalid') return State.with(s, { Draft: Signup.tried(s.Draft) });
    if (m === 'Busy') return State.with(s, { Busy: 'Yes' });
    sent.push(p);
    return State.with(s, { Sent: s.Sent + 1 });
  },
  view: (_p, s, send) => h('main', null, Signup.view(s.Draft, {
    edit: (e) => send('Edit', e), invalid: () => send('Invalid'), submit: (v) => send('Submit', v),
  }, { submit_label: 'Join', busy: s.Busy === 'Yes' })),
});

test('the form on a page: nothing is sent until every field passes', () => {
  sent.length = 0;
  const page = render(Page, {});
  A.equal(page.find_all('.field-error').length, 0, 'no messages before a submit');
  A.equal(page.find_all('.field.invalid').length, 0);
  A.equal(page.by_label('Your name').hasAttribute('aria-describedby'), false, 'nothing to point at yet');
  A.deepEqual(page.find_all('#signup-plan option').map((o) => [o.textContent, o.selected === true]),
    [['(choose one)', true], ['Free', false], ['Paid (£2)', false]]);
  A.equal(page.by_label('Height').hasAttribute('placeholder'), false);
  A.equal(page.by_label('Height').hasAttribute('autocomplete'), false);
  page.click(page.by_text('Join', 'button'));
  A.equal(sent.length, 0);
  A.equal(page.find_all('.field-error').length, 5);
  const name = page.by_label('Your name');
  A.equal(name.getAttribute('aria-invalid'), 'true');
  A.equal(name.getAttribute('aria-describedby'), 'signup-name-error');
  A.equal(page.text_of(page.find('#signup-name-error')), 'Your name: it is needed');
  page.type(name, 'Ann');
  A.equal(name.hasAttribute('aria-invalid'), false);
  page.type(page.by_label('E-mail'), 'ann@example.org');
  A.equal(page.by_label('E-mail').getAttribute('type'), 'email');
  page.type(page.by_label('Height'), '1.6');
  A.equal(page.by_label('Height').getAttribute('inputmode'), 'decimal');
  A.equal(page.by_label('Age').getAttribute('inputmode'), 'numeric');
  A.equal(page.by_label('Age').getAttribute('aria-describedby'), 'signup-age-hint');
  page.type(page.by_label('Age'), '200');
  A.equal(page.by_label('Age').getAttribute('aria-describedby'), 'signup-age-hint signup-age-error');
  page.type(page.by_label('Age'), '');
  page.choose(page.by_label('Plan'), 'Paid');
  A.deepEqual(page.find_all('#signup-plan option').map((o) => o.textContent), ['Free', 'Paid (£2)'], 'once chosen, no "choose one"');
  A.deepEqual(page.find_all('#signup-plan option').map((o) => o.selected === true), [false, true]);
  A.equal(page.find_all('.field.invalid').length > 0, true);
  A.deepEqual(page.find_all('#signup-shelf option').map((o) => o.textContent), ['(none)', 'Free', 'Paid']);
  A.equal(page.by_label('A note').tagName, 'textarea');
  A.equal(page.by_label('Born').getAttribute('type'), 'date');
  page.tick(page.by_label('I agree'));
  A.equal(page.by_label('I agree').checked, true);
  A.equal(page.by_label('Your name').getAttribute('autocomplete'), 'name');
  A.equal(page.by_label('Your name').getAttribute('placeholder'), 'Ann');
  A.equal(page.by_label('Your name').getAttribute('aria-required'), 'true');
  A.equal(page.by_label('Age').hasAttribute('aria-required'), false);
  A.equal(page.by_label('I agree').getAttribute('aria-required'), 'true');
  A.equal(page.by_label('Send news').hasAttribute('aria-required'), false);
  const event = page.submit(page.by_label('Your name'));
  A.equal(event.defaultPrevented, true, 'the browser never sends the form itself');
  A.equal(sent.length, 1);
  A.equal(sent[0].Name, 'Ann');
  A.equal(page.state().Sent, 1);
  A.deepEqual(page.errors, []);
});

test('a busy form sends nothing more', () => {
  sent.length = 0;
  const page = render(Page, {});
  page.send('Busy');
  A.equal(page.find('form').getAttribute('aria-busy'), 'true');
  A.ok(page.find('button').hasAttribute('disabled'));
  A.ok(page.by_label('Your name').hasAttribute('disabled'));
  page.submit(page.find('form'));
  A.equal(page.state().Draft.Tried, false, 'not even a refusal');
  A.equal(sent.length, 0);
});

test('what an event brings that is not text is nothing typed', () => {
  const page = render(Page, {});
  page.find('#signup-name').fire('input', { target: { value: 7 } });
  A.equal(page.state().Draft.Texts.Name, '');
  page.find('#signup-name').fire('input', { target: null });
  page.find('#signup-agree').fire('change', { target: { checked: 'yes' } });
  A.equal(page.state().Draft.Texts.Agree, false);
  A.deepEqual(page.errors, []);
});

test('view refuses wrong handlers and options', () => {
  const d = Signup.empty();
  const hs = { edit() {}, invalid() {}, submit() {} };
  A.throws(() => Signup.view({}, hs), Constraint_Error);
  A.throws(() => Signup.view(d, null), /the handlers must be a plain object/);
  for (const k of ['edit', 'invalid', 'submit']) {
    A.throws(() => Signup.view(d, { ...hs, [k]: 1 }), new RegExp(`handlers.${k} must be a function`));
  }
  A.throws(() => Signup.view(d, hs, null), /the options must be a plain object/);
  A.throws(() => Signup.view(d, hs, { colour: 'red' }), /no option colour/);
  A.throws(() => Signup.view(d, hs, { submit_label: '' }), /submit_label must be some text/);
  A.throws(() => Signup.view(d, hs, { submit_label: 3 }), /submit_label/);
  A.throws(() => Signup.view(d, hs, { id: 'Bad Id' }), /the id "Bad Id" must be/);
  A.throws(() => Signup.view(d, hs, { id: 3 }), /the id 3/);
  A.throws(() => Signup.view(d, hs, { busy: 'no' }), /busy must be true or false/);
  const v = Signup.view(d, hs, { id: 'join-2' });
  A.equal(v.attrs.id, 'join-2');
  A.equal(v.children[0].children[1].attrs.id, 'join-2-name');
  // Ids come from the form's and the fields' names.
  const Two_Words = form('Two_Words', { Long_Name: text_field(Name, { label: 'L' }) });
  const w = Two_Words.view(Two_Words.empty(), hs);
  A.equal(w.attrs.id, 'two-words');
  A.equal(w.children[0].children[1].attrs.id, 'two-words-long-name');
});
