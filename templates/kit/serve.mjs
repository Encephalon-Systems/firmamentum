// Start a site made from a template:
//
//   node templates/kit/serve.mjs templates/forum
//
// Reads the folder's site.json, keeps its data in the folder's data/
// (made if missing), and serves it at the address site.json gives
// (127.0.0.1:8000 if none). Nothing in this folder is for editing: a site
// is changed through its site.json, its HTML and its style.css.

import { fileURLToPath } from 'node:url';
import { join, resolve, relative } from 'node:path';
import { lock_builtins } from './firmamentum/index.js';
import { read_site, public_of } from './server/site.mjs';
import { open_store } from './server/store.mjs';
import { accounts as make_accounts } from './server/accounts.mjs';
import { api_table, make_server } from './server/http.mjs';
import { Public_Site } from './shared/types.js';
import * as comments from './server/features/comments.mjs';
import * as forum from './server/features/forum.mjs';
import * as social from './server/features/social.mjs';
import * as mail from './server/features/mail.mjs';

const FEATURES = { Comments: comments, Forum: forum, Social: social, Mail: mail };

/**
 * The server for the site in FOLDER, not yet listening.
 * @param {string} folder @param {{ data?: string, now?: () => any, log?: (s: string) => void, origin?: string }} [options]
 */
export function site_server(folder, options = {}) {
  const site = read_site(folder);
  const origin = options.origin ?? (site.Server.Origin || `http://${site.Server.Host}:${site.Server.Port}`);
  const store = open_store(options.data ?? join(folder, 'data'));
  const accounts = make_accounts(store, site, { now: options.now });
  const api = api_table();
  accounts.install(api);
  const shown = public_of(site);
  api.get('/api/site', Public_Site, () => shown);
  for (const f of site.Features) FEATURES[f].install({ api, store, accounts, site, now: options.now });
  const server = make_server({
    site_folder: folder, kit_folder: fileURLToPath(new URL('.', import.meta.url)), origin, api, accounts,
    behind_proxy: site.Server.Behind_Proxy, log: options.log,
  });
  return { server, site, origin, accounts };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const folder = process.argv[2];
  if (!folder) {
    console.error('usage: node templates/kit/serve.mjs <site folder>');
    process.exit(2);
  }
  let made;
  try {
    made = site_server(resolve(folder));
  } catch (e) {
    console.error(String(e && e.message || e));
    process.exit(1);
  }
  lock_builtins();
  const { server, site, origin, accounts } = made;
  for (const name of site.Admins) {
    if (!accounts.get(name)) console.log(`The admin ${name} has no account yet. To make it: node ${relative('.', fileURLToPath(new URL('make_admin.mjs', import.meta.url)))} ${folder} ${name}`);
  }
  if (origin.startsWith('https://') && !site.Server.Behind_Proxy) {
    console.log('The Origin is https, so a web server must be in front of this one. Set Server.Behind_Proxy to true in site.json, or all visitors share one limit (see templates/README.md).');
  }
  server.listen(site.Server.Port, site.Server.Host, () => console.log(`${site.Title}: ${origin}/  (Ctrl+C to stop)`));
}
