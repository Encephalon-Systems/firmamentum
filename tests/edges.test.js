// Edges the planted faults found unguarded: each assertion here fails
// when one comparison in the source is turned the wrong way.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Program_Error, list_type, Natural, Positive, fetcher, routes, saved } from '../src/index.js';

const Ns = list_type('Edge_Ns', Natural, { max: 3 });
const API = 'https://api.example.org/v1/';
const reply = (status, type = 'application/json', body = '[1]') => async () => new Response(status === 204 ? null : body, { status, headers: { 'Content-Type': type } });

test('fetching: a name alone in the address is refused, as is a password alone', () => {
  const api = fetcher({ allow: [API], fetch: reply(200) });
  A.ok(!api.allows('https://ann@api.example.org/v1/x'));
  A.ok(!api.allows('https://:pw@api.example.org/v1/x'));
});

test('fetching: the status range is 200 to 299, and a status is kept up to 999', async () => {
  A.equal((await fetcher({ allow: [API], fetch: reply(299) }).get(`${API}x`, Ns)).ok, true);
  A.equal((await fetcher({ allow: [API], fetch: reply(300) }).get(`${API}x`, Ns)).error.Status, 300);
  const odd = async () => ({ status: 999, headers: new Headers({ 'Content-Type': 'application/json' }) });
  A.equal((await fetcher({ allow: [API], fetch: odd }).get(`${API}x`, Ns)).error.Status, 999);
  const below = async () => ({ status: -1, headers: new Headers() });
  A.equal((await fetcher({ allow: [API], fetch: below }).get(`${API}x`, Ns)).error.Status, 0);
  const zero = async () => ({ status: 0, headers: new Headers() });
  const z = (await fetcher({ allow: [API], fetch: zero }).get(`${API}x`, Ns)).error;
  A.equal(z.Kind, 'Status');
  A.equal(z.Status, 0);
});

test('fetching: what counts as a JSON type', async () => {
  const kind = async (t) => (await fetcher({ allow: [API], fetch: reply(200, t) }).get(`${API}x`, Ns)).ok;
  A.equal(await kind('application/problem+json'), true);
  A.equal(await kind('application/json; charset=utf-8'), true);
  A.equal(await kind('a/+json'), false, 'no subtype before +json');
  A.equal(await kind('/x+json'), false, 'no type before the slash');
  A.equal(await kind('text/plain+json/x'), false);
  A.equal(await kind('application+json'), false, 'no slash at all');
  A.equal(await kind('application/x/y+json'), false, 'one slash only');
  A.equal(await kind(' Application/JSON ; charset=utf-8'), true);
  A.equal(await kind('text/json'), false, 'JSON is an application type');
  A.equal(await kind('application/+json'), false);
  A.equal(await kind('application/json5'), false);
  A.equal(await kind('application/x json'), false);
});

test('routes: a name must be a string, and a route has exactly its two parts', () => {
  A.throws(() => routes(5, { Home: '/' }), Program_Error);
  A.throws(() => routes('', { Home: '/' }), Program_Error);
  const S = routes('Edge_Site', { Home: '/', Post: { path: '/p/:Id', params: { Id: Positive } } });
  const home = S.route('Home');
  A.ok(!S.Route.valid({ Name: 'Home' }), 'no Params');
  A.ok(!S.Route.valid({ Params: home.Params, Other: 1 }), 'no Name');
  A.ok(!S.Route.valid({ Name: 'Home', Other: 1 }));
  A.ok(S.Route.valid(home));
  A.equal(S.match('/p/3/').Name, 'Post', 'a final slash is no segment');
  A.equal(S.match('/p//3').Name, 'Not_Found', 'an empty segment is one');
  A.equal(S.match('/p/3//').Name, 'Not_Found');
});

test('saved: a record without its marker, or with one field missing, is Damaged', () => {
  /** @type {Map<string,string>} */
  const m = new Map();
  const store = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
  const kept = saved('edge', Ns, { storage: store });
  for (const text of [
    '{"saved_by":"other","version":1,"value":[1]}',
    '{"saved_by":"firmamentum","versions":1,"value":[1]}',
    '{"saved_by":"firmamentum","version":1,"values":[1]}',
    '{"by":"firmamentum","version":1,"value":[1]}',
    '[1,2,3]',
  ]) {
    m.set('edge', text);
    A.equal(kept.load().why, 'Damaged', text);
  }
  m.set('edge', '{"saved_by":"firmamentum","version":1,"value":[1]}');
  A.equal(kept.load().ok, true);
});
