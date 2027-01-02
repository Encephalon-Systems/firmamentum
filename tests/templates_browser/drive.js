// Uses a template as a visitor would: by the words on the page, the
// labels of fields and the text of buttons, never by the code's own names.
// tools/templates_test.mjs puts it beside a fresh copy of each template;
// ?t=forum (and so on) picks what to do. Results go to /result.

// A scenario may reload the page: what it found so far waits in sessionStorage.
const results = JSON.parse(sessionStorage.getItem('results') ?? '[]');
const t = new URLSearchParams(location.search).get('t');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait until F gives something (a few seconds at most). */
async function until(what, f, ms = 6000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited for ${what}; the page says: ${document.body.innerText.slice(0, 300).replace(/\s+/g, ' ')}`);
    await sleep(40);
  }
}
const text = () => document.body.innerText;
const sees = (s) => until(`"${s}"`, () => text().includes(s));
/** The field labelled LABEL. */
const field = (label) => until(`a field labelled ${label}`, () => {
  for (const l of document.querySelectorAll('label')) {
    if (l.textContent.trim() === label) return l.control;
  }
  return null;
});
async function fill(label, value) {
  const f = await field(label);
  f.focus();
  f.value = value;
  f.dispatchEvent(new Event('input', { bubbles: true }));
}
/** Wait until the field labelled LABEL holds VALUE. */
const has = async (label, value) => {
  const f = await field(label);
  await sleep(150);
  await until(`${label} to hold "${value}" (it holds "${f.value}")`, () => [...document.querySelectorAll('label')].some((l) => l.textContent.trim() === label && l.control?.value === value));
};
/** The button (or, with LINK, the link) whose text is WORDS; the Nth of them. */
const press = async (words, n = 0, tag = 'button') => {
  const b = await until(`a ${tag} "${words}"`, () => [...document.querySelectorAll(tag)].filter((x) => x.textContent.trim() === words && !x.disabled)[n]);
  b.click();
};
const follow = (words, n = 0) => press(words, n, 'a');
const go = async (hash) => {
  location.hash = hash;
  await sleep(150);
};

async function step(name, f) {
  try {
    await f();
    results.push({ name, ok: true });
    return true;
  } catch (e) {
    results.push({ name, ok: false, message: String(e && e.message || e) });
    return false;
  }
}

const PASSWORD = 'a long enough password';
async function join(name = 'ann_t', display = 'Ann Tester') {
  await go('#/sign-up');
  await fill('Name', name);
  await fill('Name to show', display);
  await fill('Password', PASSWORD);
  await press('Join');
  await until('the header to show the name', () => document.querySelector('#site-header')?.innerText.includes(display));
}

const scenarios = {
  async login() {
    await step('a bad form says what is wrong and sends nothing', async () => {
      await go('#/sign-up');
      await fill('Name', 'Bad Name');
      await press('Join');
      await sees('Name: 3 to 20 small letters, digits or _');
      await sees('Password: at least 10 characters');
    }) &&
    await step('join', () => join()) &&
    await step('sign out', async () => {
      await press('Sign out');
      await until('the Sign in link', () => [...document.querySelectorAll('#site-header a')].some((a) => a.textContent === 'Sign in'));
    }) &&
    await step('a wrong password is refused', async () => {
      await go('#/sign-in');
      await fill('Name', 'ann_t');
      await fill('Password', 'not the password');
      await press('Sign in');
      await sees('That name and password do not match.');
    }) &&
    await step('sign in', async () => {
      await fill('Password', PASSWORD);
      await press('Sign in');
      await until('the name in the header', () => document.querySelector('#site-header').innerText.includes('Ann Tester'));
    }) &&
    await step('change the name others see', async () => {
      await go('#/account');
      await fill('Name to show', 'Ann T.');
      await press('Save the name');
      await until('the new name in the header', () => document.querySelector('#site-header').innerText.includes('Ann T.'));
    });
  },

  async comments() {
    await step('join', () => join()) &&
    await step('comment on the front page', async () => {
      await go('#/');
      await fill('Your comment', 'The first comment.');
      await press('Post the comment');
      await sees('1 comment');
      await sees('The first comment.');
      await sees('Ann Tester @ann_t');
    }) &&
    await step('reply to it', async () => {
      await press('Reply');
      await fill('Your reply', 'An answer to it.');
      await press('Reply');
      await sees('2 comments');
      await until('the reply nested', () => document.querySelector('ol.replies')?.innerText.includes('An answer to it.'));
    }) &&
    await step('edit it', async () => {
      await press('Edit');
      await fill('The comment', 'The first comment, changed.');
      await press('Save');
      await sees('The first comment, changed.');
      await sees('(edited)');
    }) &&
    await step('delete it', async () => {
      await press('Delete');
      await sees('This comment was taken down.');
      await sees('1 comment');
    }) &&
    await step('what is half written stays while something else is done', async () => {
      await fill('Your comment', 'Half written');
      await press('Delete');
      await sees('0 comments');
      await has('Your comment', 'Half written');
      await press('Post the comment');
      await sees('1 comment');
      await has('Your comment', '');
    });
  },

  async forum() {
    await step('join', () => join()) &&
    await step('the categories', async () => {
      await go('#/forum');
      await sees('Ask, and someone will answer.');
      await follow('Help');
      await sees('No topics yet.');
    }) &&
    await step('start a topic', async () => {
      await fill('Title', 'How do I begin?');
      await fill('What you want to say', 'Where should I start?');
      await press('Start the topic');
      await follow('How do I begin?');
      await sees('Where should I start?');
    }) &&
    await step('reply', async () => {
      await fill('Your reply', 'Start at the beginning.');
      await press('Post the reply');
      await sees('Start at the beginning.');
    }) &&
    await step('edit a post', async () => {
      await press('Edit', 1);
      await fill('The post', 'Start at the very beginning.');
      await press('Save');
      await sees('Start at the very beginning.');
    }) &&
    await step('a reply half written stays while a post is taken down', async () => {
      await fill('Your reply', 'Half written');
      await press('Delete', 1);
      await sees('This post was taken down.');
      await has('Your reply', 'Half written');
      await press('Post the reply');
      await until('the reply', () => document.querySelectorAll('.posts .text').length === 2);
      await has('Your reply', '');
    });
  },

  async social() {
    await step('join', () => join()) &&
    await step('post', async () => {
      await go('#/feed/0');
      await fill('What is on your mind?', 'Hello, neighbours.');
      await press('Post');
      await sees('Hello, neighbours.');
    }) &&
    await step('like', async () => {
      await press('Like (0)');
      await until('Liked (1)', () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Liked (1)'));
    }) &&
    await step('a post half written stays when one is liked', async () => {
      await fill('What is on your mind?', 'Half written');
      await press('Liked (1)');
      await until('Like (0)', () => [...document.querySelectorAll('button')].some((b) => b.textContent === 'Like (0)'));
      await has('What is on your mind?', 'Half written');
    }) &&
    await step('what one says about oneself is there to change, not to lose', async () => {
      await go('#/account');
      await fill('About you', 'I grow roses.');
      await press('Save', 0);
      await sleep(400);
      await go('#/feed/0');
      await field('What is on your mind?');
      await go('#/account');
      await has('About you', 'I grow roses.');
      await press('Save', 0);
      await fill('Present password', 'typed meanwhile');
      await fill('Name to show', 'Ann Tester');
      await press('Save the name');
      await sleep(400);
      await has('Present password', 'typed meanwhile');
      await go('#/people/ann_t/0');
      await sees('I grow roses.');
      await go('#/feed/0');
      await field('What is on your mind?');
    }) &&
    await step('the profile', async () => {
      await follow('Ann Tester', 1);
      await sees('@ann_t');
      await until('a Posts heading', () => [...document.querySelectorAll('h2')].some((x) => x.textContent === 'Posts'));
    });
  },

  async mail() {
    await step('join', () => join()) &&
    await step('a letter to a stranger is refused', async () => {
      await go('#/compose');
      await fill('To', 'nobody_here');
      await fill('The letter', 'Hello?');
      await press('Send');
      await sees('There is nobody here called nobody_here.');
    }) &&
    await step('write a letter', async () => {
      await fill('To', 'ann_t');
      await fill('Subject', 'A note to myself');
      await fill('The letter', 'Remember the milk.');
      await press('Send');
      await sees('A note to myself');
    }) &&
    await step('read it from the inbox', async () => {
      await go('#/mail/Inbox/1');
      await sees('1 new');
      await follow('A note to myself');
      await sees('Remember the milk.');
    }) &&
    await step('delete it', async () => {
      await press('Delete');
      await sees('No letters.');
    });
  },
  async embed() {
    await step('on an ordinary page, the box asks a visitor to sign in', async () => {
      await sees('0 comments');
      await sees('No comments yet.');
      await until('the Sign in link', () => [...document.querySelectorAll('a')].some((a) => a.textContent === 'Sign in' && a.getAttribute('href') === '/#/sign-in'));
    }) &&
    await step('join elsewhere on the site', async () => {
      const joined = await fetch('/api/account/signup', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ Name: 'ann_t', Display: 'Ann Tester', Password: PASSWORD }),
      }).then((r) => r.json());
      if (!joined.Ok) throw new Error(joined.Problem);
    }) && await (async () => {
      sessionStorage.setItem('results', JSON.stringify(results));
      location.href = '/drive-article.html?t=embed_signed_in';
      await new Promise(() => {});   //  the page is going
    })();
  },

  async embed_signed_in() {
    await step('comment on the article', async () => {
      await fill('Your comment', 'Under the article.');
      await press('Post the comment');
      await sees('1 comment');
      await sees('Under the article.');
    }) &&
    await step('a comment half written stays while another is answered', async () => {
      await fill('Your comment', 'Half written');
      await press('Reply');
      await fill('Your reply', 'An answer.');
      await press('Reply');
      await sees('An answer.');
      await has('Your comment', 'Half written');
    }) &&
    await step('the front page has comments of its own', async () => {
      const home = await fetch('/api/comments?thread=home').then((r) => r.json());
      if (home.length !== 0) throw new Error('the article\'s comment showed on the front page');
    });
  },
};

await sleep(300);
if (t === 'embed' || t === 'embed_signed_in') await sleep(500);   //  the box loads first
await scenarios[t]();
sessionStorage.removeItem('results');
// What any part of the page refused, said by the page itself.
fetch('/result', { method: 'POST', body: JSON.stringify({ agent: navigator.userAgent, template: t, results }) });
