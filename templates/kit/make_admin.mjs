// Make the account of a site's admin, or give it a new password:
//
//   node templates/kit/make_admin.mjs templates/forum the_name
//
// The name must be in the Admins of the folder's site.json. It asks for
// the password (or reads one line, if its input is not a keyboard). Stop
// the site first: a running one would write over the account.

import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { resolve } from 'node:path';
import { site_server } from './serve.mjs';

/** Whether something answers at HOST:PORT. @param {string} host @param {number} port @returns {Promise<boolean>} */
const answers = (host, port) => new Promise((done) => {
  const s = connect({ host, port, timeout: 2000 });
  const end = (/** @type {boolean} */ yes) => {
    s.destroy();
    done(yes);
  };
  s.on('connect', () => end(true)).on('error', () => end(false)).on('timeout', () => end(false));
});

/** One line, never shown as it is typed. @param {string} question @returns {Promise<string>} */
const ask = (question) => new Promise((done) => {
  process.stderr.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, then) => then() });
  const lines = createInterface({ input: process.stdin, output: silent, terminal: process.stdin.isTTY === true });
  let line = '';
  lines.once('line', (l) => {
    line = l;
    lines.close();
  });
  lines.on('close', () => {
    process.stderr.write('\n');
    done(line);
  });
});

const [folder, name] = process.argv.slice(2);
if (!folder || !name) {
  console.error('usage: node templates/kit/make_admin.mjs <site folder> <name>');
  process.exit(2);
}
try {
  const { site, accounts } = site_server(resolve(folder));
  if (await answers(site.Server.Host, site.Server.Port)) {
    throw new Error(`Something is running at ${site.Server.Host}:${site.Server.Port}. Stop the site first, then start it again after this.`);
  }
  const fresh = await accounts.make_admin(name, await ask(`Password for ${name}: `));
  console.log(fresh ? `${name} now has an account.` : `${name} had an account already. It has the new password, and is signed out everywhere.`);
} catch (e) {
  console.error(String(e && e.message || e));
  process.exit(1);
}
