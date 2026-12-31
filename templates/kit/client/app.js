// @ts-check
// The page code of a site made from a template. index.html loads it; there
// is nothing here to change.

import { start } from './shell.js';
import { Header, Problem_Page } from './parts.js';
import { home_page } from './home.js';
import { account_pages } from './account.js';
import { forum_pages } from './forum.js';
import { social_pages } from './social.js';
import { mail_pages } from './mail.js';
import { app } from './shell.js';

const element = (/** @type {string} */ id) => {
  const e = document.getElementById(id);
  if (!e) throw new Error(`index.html needs an element with id="${id}"`);
  return e;
};

await start({
  header: element('site-header'),
  main: element('site-main'),
  pages: [home_page, account_pages, forum_pages, social_pages, mail_pages],
  Header,
  Problem_Page,
});
const footer = document.getElementById('site-footer');
if (footer && app.site) footer.textContent = app.site.Footer;
