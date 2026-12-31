// Run: node --test tests/
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Assertion_Error, Program_Error,
  contract, assert, set_contracts, contracts_enabled,
  range, modular, enumeration, real, string_type, subtype,
  Integer, Natural, Positive, Boolean, Float,
  record, array_type,
} from '../src/index.js';

const CE = Constraint_Error;

test('ranges refuse what is outside them', () => {
  const Percent = range('Percent', 0, 100);
  A.equal(Percent.check(0), 0);
  A.equal(Percent.check(100), 100);
  for (const bad of [-1, 101, 1.5, NaN, Infinity, '5', null, undefined, 5n, {}, []]) {
    A.throws(() => Percent.check(bad), CE, String(bad));
    A.equal(Percent.valid(bad), false);
  }
  A.equal(Percent.image(7), '7');
  A.equal([...range('Small', 1, 3).values()].join(), '1,2,3');
});

test('integer arithmetic is checked, as Ada checks overflow', () => {
  const Byte = range('Byte', -128, 127);
  A.equal(Byte.add(100, 27), 127);
  A.throws(() => Byte.add(100, 28), CE);
  A.throws(() => Byte.neg(-128), CE);
  A.throws(() => Integer.add(Number.MAX_SAFE_INTEGER, 1), CE);
  A.throws(() => Integer.mul(2 ** 30, 2 ** 30), CE);
  A.equal(Integer.mul(-(2 ** 26), 2 ** 26), -(2 ** 52));
  A.throws(() => Integer.div(1, 0), CE);
  // Ada's "/" is toward zero; rem has the dividend's sign, mod the divisor's.
  A.equal(Integer.div(-7, 2), -3);
  A.equal(Integer.rem(-7, 2), -1);
  A.equal(Integer.mod(-7, 2), 1);
  A.equal(Integer.mod(7, -2), -1);
  A.ok(Object.is(Integer.rem(-4, 2), 0), 'never -0');
  A.ok(Object.is(Integer.neg(0), 0), 'never -0');
  A.throws(() => Positive.pred(1), CE);
  A.throws(() => Natural.sub(0, 1), CE);
  A.throws(() => Byte.add(1, 200), CE, 'an operand outside the type');
});

test("'Value reads Ada's numerals and nothing else", () => {
  A.equal(Integer.value(' -1_000 '), -1000);
  for (const bad of ['', '1e3', '0x10', '1__0', '_1', '1_', '1.0', '١٢', '+', '9007199254740993']) {
    A.throws(() => Integer.value(bad), CE, bad);
  }
  A.throws(() => Natural.value('-1'), CE);
});

test('subtypes and predicates', () => {
  const Digit = Integer.subtype('Digit', 0, 9);
  A.equal(Digit.check(9), 9);
  A.throws(() => Digit.check(10), CE);
  A.throws(() => Natural.subtype('Bad', -1, 3), Program_Error);
  const Even = subtype('Even', Integer, (v) => v % 2 === 0, 'being even');
  A.equal(Even.check(4), 4);
  A.throws(() => Even.check(3), /being even/);
  A.throws(() => Even.check('4'), CE);
  const Sloppy = subtype('Sloppy', Integer, () => 1);
  A.throws(() => Sloppy.check(1), Program_Error, 'a truthy predicate is a mistake, not a yes');
});

test('modular types wrap round', () => {
  const U8 = modular('U8', 256);
  A.equal(U8.add(250, 10), 4);
  A.equal(U8.sub(0, 1), 255);
  A.equal(U8.mul(16, 16), 0);
  A.equal(U8.not(0), 255);
  A.equal(U8.shift_left(0x81, 1), 2);
  A.equal(U8.xor(0xf0, 0xff), 0x0f);
  A.throws(() => U8.add(256, 0), CE);
  const U32 = modular('U32', 2 ** 32);
  A.equal(U32.not(0), 2 ** 32 - 1);
  A.equal(U32.and(2 ** 32 - 1, 2 ** 31), 2 ** 31);
  A.equal(U32.mul(2 ** 31, 3), 2 ** 31);
  A.throws(() => modular('Ten', 10).and(1, 2), Program_Error);
});

test('enumerations', () => {
  const Colour = enumeration('Colour', ['Red', 'Green', 'Blue']);
  A.equal(Colour.Red, 'Red');
  A.equal(Colour.succ('Red'), 'Green');
  A.throws(() => Colour.succ('Blue'), CE);
  A.equal(Colour.pos('Blue'), 2);
  A.equal(Colour.val(1), 'Green');
  A.throws(() => Colour.val(3), CE);
  A.equal(Colour.value(' green '), 'Green');
  A.throws(() => Colour.check('red'), CE, 'a value is the literal as declared');
  A.throws(() => Colour.check('toString'), CE);
  A.throws(() => enumeration('E', ['A', 'a']), Program_Error);
  A.throws(() => enumeration('E', ['check']), Program_Error);
  A.ok(Colour.less('Red', 'Blue'));
});

test('reals never hold NaN or an infinity', () => {
  const Unit = real('Unit', 0, 1);
  A.equal(Unit.check(0.5), 0.5);
  A.throws(() => Unit.check(NaN), CE);
  A.throws(() => Float.check(Infinity), CE);
  A.throws(() => Float.mul(1e308, 10), CE);
  A.throws(() => Float.div(1, 0), CE);
  A.throws(() => Unit.add(0.6, 0.6), CE);
});

test('strings: lengths in characters, well-formed, whole-string patterns', () => {
  const Code = string_type('Code', { min: 2, max: 3, pattern: /[A-Z]+/ });
  A.equal(Code.check('AB'), 'AB');
  A.throws(() => Code.check('A'), CE);
  A.throws(() => Code.check('ABCD'), CE);
  A.throws(() => Code.check('ab'), CE);
  A.throws(() => Code.check('xAB'), CE, 'the pattern must match the whole string');
  const Two = string_type('Two', { max: 2 });
  A.equal(Two.check('😀😀'), '😀😀', 'two characters, four UTF-16 units');
  A.throws(() => Two.check('\ud800'), CE, 'a lone surrogate');
  A.equal(Two.length('😀'), 1);
});

test('records hold exactly their fields, frozen', () => {
  const Point = record('Point', { X: Integer, Y: Integer, Label: { type: string_type('Label', { max: 8 }), default: '' } });
  const p = Point.make({ X: 1, Y: 2 });
  A.equal(p.Label, '');
  A.ok(Object.isFrozen(p));
  A.throws(() => { 'use strict'; p.X = 5; }, TypeError);
  A.throws(() => Point.make({ X: 1 }), /Y is missing/);
  A.throws(() => Point.make({ X: 1, Y: 2, Z: 3 }), /no field Z/);
  A.throws(() => Point.make({ X: 1, Y: 2.5 }), CE);
  A.throws(() => Point.make(Object.assign(Object.create({ X: 1 }), { Y: 2 })), CE, 'not a plain object');
  A.throws(() => Point.make({ X: 1, Y: 2, [Symbol('s')]: 1 }), CE);
  A.throws(() => Point.make({ X: 1, Y: 2, __proto__: { X: 1 } }), CE);
  const q = Point.with(p, { Y: 7 });
  A.equal(q.Y, 7);
  A.equal(p.Y, 2);
  A.ok(Point.equal(p, Point.make({ X: 1, Y: 2 })));
  A.throws(() => Point.check({ X: 1, Y: 2, Label: '' }), CE, 'only values made by the type');
  A.equal(Point.image(p), '(X => 1, Y => 2, Label => )');
});

test('record invariants', () => {
  const Span = record('Span', { First: Integer, Last: Integer }, { invariant: (s) => s.First <= s.Last + 1 });
  Span.make({ First: 1, Last: 0 });
  A.throws(() => Span.make({ First: 3, Last: 0 }), /invariant/);
  const s = Span.make({ First: 1, Last: 5 });
  A.throws(() => Span.with(s, { First: 9 }), /invariant/);
});

test('arrays are checked at every index', () => {
  const Index = range('Index', 1, 3);
  const Row = array_type('Row', Index, Natural);
  const r = Row.filled(0);
  r.set(2, 5);
  A.equal(r.get(2), 5);
  A.throws(() => r.get(0), CE);
  A.throws(() => r.get(4), CE);
  A.throws(() => r.set(1, -1), CE);
  A.throws(() => r.set('1', 1), CE);
  A.equal([...r].join(), '0,5,0');
  A.ok(Object.isFrozen(r));
  A.equal(r.length, 3);
  A.equal(Object.keys(r).length, 0, 'nothing reachable but through get and set');
  A.throws(() => Row.make([1, 2]), CE);
  A.throws(() => Row.make([1, , 3]), /hole/);
  const k = Row.make([1, 2, 3], { constant: true });
  A.throws(() => k.set(1, 0), CE);
  A.throws(() => Row.check([1, 2, 3]), CE);
  const Day = enumeration('Day', ['Mon', 'Tue']);
  const Hours = array_type('Hours', Day, Natural);
  const h = Hours.make([8, 7]);
  A.equal(h.get('Tue'), 7);
  A.throws(() => h.get(1), CE);
  A.deepEqual([...h.entries()], [['Mon', 8], ['Tue', 7]]);
  A.throws(() => array_type('Huge', Integer, Natural), Program_Error);
});

test('contracts: pre, post with old values, assertions', () => {
  const sqrt = contract('Sqrt', {
    pre: (x) => Natural.valid(x),
    post: ({ result, args: [x] }) => result * result <= x && (result + 1) * (result + 1) > x,
  }, (x) => Math.floor(Math.sqrt(x)));
  A.equal(sqrt(17), 4);
  A.throws(() => sqrt(-1), /Sqrt: precondition failed/);
  const broken = contract('Broken', { post: ({ result }) => result > 0 }, () => 0);
  A.throws(() => broken(), Assertion_Error);
  const counter = { n: 0 };
  const bump = contract('Bump', {
    old: () => counter.n,
    post: ({ old }) => counter.n === old + 1,
  }, () => { counter.n += 1; });
  bump();
  A.equal(counter.n, 1);
  A.throws(() => contract('Truthy', { pre: () => 1 }, () => 0)(), Program_Error);
  A.throws(() => contract('Typo', { prec: () => true }, () => 0), Program_Error);
  A.throws(() => assert(false, 'here'), /here/);
  A.throws(() => assert(1), Assertion_Error, 'only true passes');
});

test('contracts switch off; type checks do not', () => {
  const f = contract('F', { pre: () => false }, () => 1);
  set_contracts(false);
  try {
    A.equal(contracts_enabled(), false);
    A.equal(f(), 1);
    assert(false);
    A.throws(() => Natural.check(-1), CE);
  } finally {
    set_contracts(true);
  }
  A.throws(() => f(), Assertion_Error);
  A.throws(() => set_contracts(0), Program_Error);
});

test('types and their parts cannot be changed', () => {
  'use strict';
  A.ok(Object.isFrozen(Integer));
  A.throws(() => { Integer.first = 0; }, TypeError);
  A.ok(Object.isFrozen(Constraint_Error.prototype));
  A.ok(Object.isFrozen(Boolean));
  A.throws(() => Boolean.check(1), CE);
});

test('messages never run a value\'s own code', () => {
  const hostile = { toString() { throw new Error('ran'); }, valueOf() { throw new Error('ran'); } };
  A.throws(() => Integer.check(hostile), CE);
  A.throws(() => string_type('S').check(hostile), CE);
});

test('only types Firmamentum made are types', async () => {
  const { record: rec, list_type: lt, subtype: st, array_type: at, range: rg } = await import('../src/index.js');
  const fake = { kind: 'range', name: 'Fake', check: (v) => v, valid: () => true, image: String, first: 0, last: 1 };
  A.throws(() => rec('R', { X: fake }), Program_Error);
  A.throws(() => lt('L', fake), Program_Error);
  A.throws(() => st('S', fake, () => true), Program_Error);
  A.throws(() => at('A', fake, Integer), Program_Error);
  A.throws(() => at('A', rg('I', 1, 2), fake), Program_Error);
  A.throws(() => rec('R', { X: { ...Integer } }), Program_Error, 'a copy of a type is not one');
});

test('lists: frozen, checked, bounded', async () => {
  const { list_type: lt } = await import('../src/index.js');
  const Point = record('Point', { X: Integer });
  const Points = lt('Points', Point, { max: 3 });
  const p = (x) => Point.make({ X: x });
  const l = Points.make([p(1), p(2)]);
  A.ok(Object.isFrozen(l));
  A.equal(l.map((q) => q.X).join(), '1,2');
  A.throws(() => { 'use strict'; l.push(p(3)); }, TypeError);
  A.throws(() => Points.make([p(1), { X: 2 }]), CE, 'an element not made by its type');
  A.throws(() => Points.make([p(1), p(2), p(3), p(4)]), CE);
  A.throws(() => Points.make([p(1), , p(3)]), CE);
  A.throws(() => Points.check([p(1)]), CE, 'not frozen');
  const extra = [p(1)];
  extra.x = 1;
  A.throws(() => Points.check(Object.freeze(extra)), CE);
  const sub = Object.freeze(Object.setPrototypeOf([p(1)], class extends Array {}.prototype));
  A.throws(() => Points.check(sub), CE);
  const getter = [];
  Object.defineProperty(getter, 0, { get: () => p(1), enumerable: true });
  A.throws(() => Points.check(Object.freeze(getter)), CE);
  A.equal(Points.append(l, p(9)).length, 3);
  A.equal(l.length, 2, 'append makes a new list');
  A.equal(Points.remove_at(l, 0)[0].X, 2);
  A.throws(() => Points.remove_at(l, 5), CE);
  A.ok(Points.equal(Points.replace_at(l, 1, p(2)), l));
  // A record holding a list is frozen all the way down.
  const Shape = record('Shape', { Corners: Points });
  const s = Shape.make({ Corners: l });
  A.throws(() => Shape.make({ Corners: [p(1)] }), CE);
  A.ok(Object.isFrozen(s.Corners) && Object.isFrozen(s.Corners[0]));
});
