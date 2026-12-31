import { test } from 'node:test';
import { strict as A } from 'node:assert';
import {
  Constraint_Error, Program_Error, record, string_type, list_type, Natural, Integer,
  Time, Duration, time_of, time_of_iso, time_of_date, iso, clock, add, subtract, difference, earlier,
  seconds, minutes, hours, days, format_time, format_ago, from_json, h, component, mount,
} from '../src/index.js';
import { Fake_Document } from './fake_dom.js';

const CE = Constraint_Error;
const noon = time_of_iso('2026-12-31T12:00:00Z');

test('a Time is not a number, and a Duration is not a Time', () => {
  A.throws(() => Time.check(0), CE);
  A.throws(() => Time.check({ Milliseconds: 0 }), CE, 'only a Time made as one');
  A.throws(() => add(noon, noon), CE, 'Time + Time');
  A.throws(() => add(5, 5), CE);
  A.equal(iso(add(noon, minutes(90))), '2026-12-31T13:30:00.000Z');
  A.equal(difference(add(noon, hours(2)), noon), 7_200_000);
  A.equal(difference(noon, add(noon, seconds(1))), -1000);
  A.ok(earlier(subtract(noon, days(1)), noon));
  A.throws(() => add(noon, 1.5), CE);
  A.throws(() => add(time_of_iso('9999-12-31T23:59:59Z'), seconds(1)), CE, 'past year 9999');
  A.throws(() => subtract(time_of_iso('0001-01-01'), 1), CE, 'before year 1');
  A.throws(() => days(1e12), CE);
});

test('ISO 8601: what it names, or refused', () => {
  A.equal(iso(time_of_iso('2026-12-31T08:00:00-05:00')), '2026-12-31T13:00:00.000Z');
  A.equal(iso(time_of_iso('2024-02-29')), '2024-02-29T00:00:00.000Z');
  A.equal(iso(time_of_iso('0050-06-01T00:00Z')), '0050-06-01T00:00:00.000Z', 'not read as 1950');
  A.equal(iso(time_of_iso('2026-01-01T00:00:00.5Z')), '2026-01-01T00:00:00.500Z');
  for (const bad of ['2026-02-29', '2026-12-31T12:00:00', '2026-12-31 12:00Z', '2026-13-01', '2026-12-32', '1999-1-1',
    '2026-12-31T24:00Z', '2026-12-31T12:60Z', '0000-01-01', '+002026-01-01', 'yesterday', '', '2026-12-31T12:00+25:00']) {
    A.throws(() => time_of_iso(bad), CE, bad);
  }
  A.throws(() => time_of_date(new Date(NaN)), CE);
  A.equal(time_of_date(new Date(0)).Milliseconds, 0);
  A.equal(clock(() => 1234.9).Milliseconds, 1234);
});

test('formatting, in a language and a zone', () => {
  A.equal(format_time(noon, { locale: 'en-GB', zone: 'UTC' }), '12:00:00');
  A.equal(format_time(noon, { date: 'long', locale: 'en-US', zone: 'UTC' }), 'December 31, 2026');
  A.match(format_time(noon, { date: 'short', time: 'short', locale: 'en-GB', zone: 'Asia/Tokyo' }), /^31\/12\/2026, 21:00$/);
  A.throws(() => format_time(noon, { zone: 'Mars/Base' }), CE);
  A.throws(() => format_time(noon, { locale: 'not a language!' }), CE);
  A.throws(() => format_time(noon, { date: 'huge' }), CE);
  A.throws(() => format_time(noon, { colour: 'red' }), Program_Error);
  A.throws(() => format_time(0), CE);
  const ago = (d) => format_ago(add(noon, d), noon, { locale: 'en' });
  A.equal(ago(seconds(-3)), 'now');
  A.equal(ago(seconds(-45)), '45 seconds ago');
  A.equal(ago(minutes(-5)), '5 minutes ago');
  A.equal(ago(hours(-1)), '1 hour ago');
  A.equal(ago(days(-1)), 'yesterday');
  A.equal(ago(days(2)), 'in 2 days');
  A.equal(ago(days(-21)), '3 weeks ago');
  A.equal(ago(days(-400)), 'last year');
  A.equal(format_ago(subtract(noon, minutes(5)), noon, { locale: 'fr' }), 'il y a 5 minutes');
});

test('from_json: data from outside, checked all the way down', () => {
  const Post = record('Post', {
    Id: Natural, Title: string_type('Title', { min: 1, max: 80 }), Posted: Time,
    Tags: list_type('Tags', string_type('Tag', { max: 10 }), { max: 3 }),
  });
  const Posts = list_type('Posts', Post, { max: 50 });
  const data = JSON.parse('[{"Id":1,"Title":"Hello","Posted":"2026-12-31T09:00:00Z","Tags":["news"]}]');
  const posts = from_json(Posts, data);
  A.ok(Object.isFrozen(posts) && Object.isFrozen(posts[0]) && Object.isFrozen(posts[0].Tags));
  A.equal(iso(posts[0].Posted), '2026-12-31T09:00:00.000Z');
  const bad = (d, re) => A.throws(() => from_json(Posts, d), re);
  bad([{ Id: 1, Title: 'x', Posted: 'soon', Tags: [] }], /Posts\[0\]\.Posted/);
  bad([{ Id: -1, Title: 'x', Posted: '2026-01-01', Tags: [] }], /Posts\[0\]\.Id/);
  bad([{ Id: 1, Title: '', Posted: '2026-01-01', Tags: [] }], /Title/);
  bad([{ Id: 1, Title: 'x', Posted: '2026-01-01', Tags: [], Admin: true }], /no field Admin/);
  bad([{ Id: 1, Title: 'x', Posted: '2026-01-01' }], /Tags is missing/);
  bad([{ Id: 1, Title: 'x', Posted: '2026-01-01', Tags: ['a', 'b', 'c', 'd'] }], /more than 3/);
  bad(JSON.parse('[{"__proto__":{"x":1},"Id":1,"Title":"x","Posted":"2026-01-01","Tags":[]}]'), /no field __proto__/);
  bad({ length: 1 }, /not a list/);
  A.throws(() => from_json({ check: (v) => v, valid: () => true }, 1), Program_Error);
});

/** A clock the test moves by hand. */
function hand_clock(start) {
  let now = start;
  let next_id = 1;
  const running = new Map();
  return {
    timers: {
      set_interval: (f, ms) => { running.set(next_id, { f, ms, due: now + ms }); return next_id++; },
      clear_interval: (id) => { running.delete(id); },
      now: () => now,
    },
    running,
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...running.values()].filter((t) => t.due <= end).sort((a, b) => a.due - b.due)[0];
        if (!due) break;
        now = due.due;
        due.due += due.ms;
        due.f();
      }
      now = end;
    },
  };
}

const Nothing = record('Nothing', {});

const Clock = component('Clock', {
  props: Nothing,
  state: record('Clock_State', { Now: Time, Ticks: Natural }),
  init: () => Clock.state.make({ Now: time_of(0), Ticks: 0 }),
  messages: { Tick: Time },
  every: { Tick: 1000 },
  update: (s, _n, now) => Clock.state.with(s, { Now: now, Ticks: s.Ticks + 1 }),
  view: (_p, s) => h('time', null, format_time(s.Now, { locale: 'en-GB', zone: 'UTC' })),
});

function show(c, props, hc) {
  const doc = new Fake_Document();
  const el = doc.createElement('div');
  const errors = [];
  const m = mount(c, props, el, { document: doc, on_error: (e) => errors.push(e), timers: hc.timers });
  return { el, m, errors };
}

test('a clock ticks, and its timer stops when it goes', () => {
  const hc = hand_clock(noon.Milliseconds);
  const { el, m } = show(Clock, {}, hc);
  A.equal(hc.running.size, 1);
  hc.advance(3500);
  A.equal(m.state().Ticks, 3);
  A.equal(el.find('time').html, '<time>12:00:03</time>');
  m.unmount();
  A.equal(hc.running.size, 0, 'the timer stopped with the component');
  hc.advance(5000);
  A.equal(m.state().Ticks, 3);
});

test('a child component\'s timer stops when the child goes, and only then', () => {
  const hc = hand_clock(noon.Milliseconds);
  const Page = component('Page', {
    props: Nothing,
    state: record('Page_State', { Show: Natural }),
    init: () => Page.state.make({ Show: 1 }),
    messages: { Set: Natural },
    update: (s, _n, v) => Page.state.with(s, { Show: v }),
    view: (_p, s) => h('main', null, s.Show === 1 ? h(Clock) : h('p', null, 'no clock'), h('p', null, String(s.Show))),
  });
  const { m } = show(Page, {}, hc);
  A.equal(hc.running.size, 1);
  m.send('Set', 1);
  A.equal(hc.running.size, 1, 'kept: still on the page');
  m.send('Set', 0);
  A.equal(hc.running.size, 0);
  m.send('Set', 1);
  A.equal(hc.running.size, 1, 'a new clock, a new timer');
  A.throws(() => m.send('Set', -1), CE, 'a payload from outside is checked too');
  A.throws(() => m.send('Explode'), Program_Error);
});

test('a refused change starts no timer', () => {
  const hc = hand_clock(0);
  const Page = component('Refusing_Page', {
    props: Nothing,
    state: record('Refusing_State', { Link: string_type('Link') }),
    init: () => Page.state.make({ Link: '/' }),
    messages: { Go: string_type('Link_Text') },
    update: (s, _n, l) => Page.state.with(s, { Link: l }),
    view: (_p, s) => h('main', null, h(Clock), h('a', { href: s.Link }, 'x')),
  });
  const Outer = component('Outer', {
    props: Nothing,
    state: record('Outer_State', { On: Natural }),
    init: () => Outer.state.make({ On: 0 }),
    messages: { On: Natural },
    update: (s, _n, v) => Outer.state.with(s, { On: v }),
    view: (_p, s) => h('div', null, s.On ? h('div', null, h(Clock), h('a', { href: 'javascript:x' }, 'bad')) : 'off'),
  });
  const { m, errors } = show(Outer, {}, hc);
  m.send('On', 1);
  A.equal(errors.length, 1);
  A.equal(hc.running.size, 0, 'the clock in the refused page never started');
  void Page;
});

test('timed messages are declared properly', () => {
  const base = {
    props: Nothing, state: Nothing, init: () => Nothing.make({}), update: (s) => s, view: () => h('p'),
  };
  A.throws(() => component('T1', { ...base, messages: {}, every: { Tick: 1000 } }), /not a message/);
  A.throws(() => component('T2', { ...base, messages: { Tick: Integer }, every: { Tick: 1000 } }), /Time or nothing/);
  A.throws(() => component('T3', { ...base, messages: { Tick: null }, every: { Tick: 1 } }), /16 ms/);
  A.throws(() => component('T4', { ...base, messages: { Tick: null }, every: { Tick: 1.5e3 + 0.5 } }), Program_Error);
  A.ok(component('T5', { ...base, messages: { Tick: null }, every: { Tick: 60_000 } }));
  A.throws(() => mount(Clock, {}, new Fake_Document().createElement('div'), { timers: {} }), Program_Error);
  A.throws(() => mount(Clock, {}, new Fake_Document().createElement('div'), { colour: 1 }), Program_Error);
});

test('a failing tick changes nothing and the timer goes on', () => {
  const hc = hand_clock(0);
  let fail = true;
  const Flaky = component('Flaky', {
    props: Nothing,
    state: record('Flaky_State', { N: Natural }),
    init: () => Flaky.state.make({ N: 0 }),
    messages: { Tick: null },
    every: { Tick: 100 },
    update: (s) => { if (fail) throw new CE('not now'); return Flaky.state.with(s, { N: s.N + 1 }); },
    view: (_p, s) => h('p', null, String(s.N)),
  });
  const { m, errors } = show(Flaky, {}, hc);
  hc.advance(250);
  A.equal(errors.length, 2);
  A.equal(m.state().N, 0);
  fail = false;
  hc.advance(100);
  A.equal(m.state().N, 1);
  void Duration;
});
