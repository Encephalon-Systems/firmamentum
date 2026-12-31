// The notice board example (examples/notice-board), in a real browser.
import { start_board } from '/examples/notice-board/board.js';
import { start_header } from '/examples/notice-board/site.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(f, ms = 3000) {
  for (let t = 0; t < ms; t += 50) {
    if (f()) return true;
    await wait(50);
  }
  return false;
}

/** Each check is (name, f): f may be async here, so these run in turn. */
export async function run(check, ok) {
  const area = document.createElement('div');
  document.body.appendChild(area);
  const head_el = document.createElement('div');
  const board_el = document.createElement('div');
  area.append(head_el, board_el);

  const header = start_header(head_el, 'Home');
  const before = head_el.querySelector('time').textContent;
  const board = start_board(board_el, '/examples/notice-board/notices.json');
  const loaded = await until(() => board_el.querySelectorAll('article').length === 2);

  check('the notices load from JSON, checked, newest first', () => {
    ok(loaded, board_el.textContent);
    const titles = [...board_el.querySelectorAll('article h2')].map((e) => e.textContent);
    ok(titles.join('|') === 'Library hours|Welcome', titles.join('|'));
    ok(/ago|yesterday|last/.test(board_el.querySelector('.posted').textContent), board_el.querySelector('.posted').textContent);
    ok(board_el.querySelector('article time').getAttribute('datetime') === '2026-12-30T16:30:00.000Z');
  });

  check('the header marks this page', () => {
    ok(head_el.querySelector('[aria-current="page"]').textContent === 'Notices');
    ok(head_el.querySelectorAll('nav a').length === 2);
  });

  const form = board_el.querySelector('form');
  const title = board_el.querySelector('#notice-title');
  const body = board_el.querySelector('#notice-body');
  const type = (el, text) => {
    el.value = text;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };

  check('posting with no title says what is wrong, and posts nothing', () => {
    form.querySelector('button').click();
    ok(board_el.querySelector('[role="alert"]').textContent === 'A notice needs a title.');
    ok(board_el.querySelectorAll('article').length === 2);
  });

  check('a notice is posted, the form emptied', () => {
    type(title, '  Lost keys  ');
    type(body, 'Found by the door: <b>ask</b> at the desk.');
    form.querySelector('button').click();
    const articles = board_el.querySelectorAll('article');
    ok(articles.length === 3, String(articles.length));
    ok(articles[0].querySelector('h2').textContent === 'Lost keys');
    ok(articles[0].querySelector('p').textContent.includes('<b>ask</b>'), 'text stays text');
    ok(articles[0].querySelector('b') === null);
    ok(articles[0].querySelector('.posted').textContent === 'Posted now');
    ok(title.value === '' && body.value === '');
    ok(board_el.querySelector('[role="alert"]') === null);
  });

  check('the form never really submits', () => {
    ok(location.pathname === '/tests/browser/index.html');
  });

  await wait(1100);
  check('the header clock ticks', () => {
    ok(head_el.querySelector('time').textContent !== before, before);
  });

  const failing = document.createElement('div');
  area.appendChild(failing);
  const bad = start_board(failing, '/examples/notice-board/no-such-file.json');
  const told = await until(() => failing.querySelector('[role="alert"]') !== null);
  check('a missing file is said plainly', () => {
    ok(told);
    ok(failing.querySelector('[role="alert"]').textContent === 'The notices could not be read. Try again later.');
  });

  check('unmounting stops the clock and empties the page', () => {
    header.unmount();
    board.unmount();
    bad.unmount();
    ok(head_el.childNodes.length === 0 && board_el.childNodes.length === 0);
  });
  area.remove();
}
