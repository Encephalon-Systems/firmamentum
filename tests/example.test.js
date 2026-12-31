// The guide's own examples (docs/GUIDE.md), run as written.
import { test } from 'node:test';
import { strict as A } from 'node:assert';
import { Board, Notices } from '../examples/notice-board/board.js';
import { Header } from '../examples/notice-board/site.js';
import { from_json, clock, add, minutes, difference, Constraint_Error } from '../examples/notice-board/firmamentum/index.js';
import { readFile } from 'node:fs/promises';

test('section 12: update, tested without a browser', () => {
  const s0 = Board.init({});
  const s1 = Board.update(s0, 'Edit_Title', 'Lost keys');
  const s2 = Board.update(s1, 'Post', undefined);
  A.equal(s2.Problem, 'A notice needs some text.');
  const s3 = Board.update(Board.update(s2, 'Edit_Body', 'By the door.'), 'Post', undefined);
  A.equal(s3.Problem, '');
  A.equal(s3.Notices.length, 1);
  A.equal(s3.Notices[0].Title, 'Lost keys');
  A.equal(s3.Draft_Title, '');
  const long = Board.update(Board.update(s0, 'Edit_Title', 'x'.repeat(81)), 'Post', undefined);
  A.equal(long.Problem, 'A title is at most 80 characters.');
  A.ok(Board.state.valid(s3));
  void Header;
});

test('the sample data is what the board reads', async () => {
  const data = JSON.parse(await readFile(new URL('../examples/notice-board/notices.json', import.meta.url), 'utf8'));
  A.equal(from_json(Notices, data).length, 2);
});

test('section 8: Time and Duration', () => {
  const now = clock();
  const later = add(now, minutes(5));
  A.equal(difference(later, now), 300000);
  A.throws(() => add(now, now), Constraint_Error);
});
