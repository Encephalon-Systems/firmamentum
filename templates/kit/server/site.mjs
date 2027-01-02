// A site's settings: its site.json, read and checked. Anything missing
// takes the default below; anything wrong stops the server with a message
// naming it, before it serves a single page.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { record, list_type, string_type, Positive, Boolean, from_json } from '../firmamentum/index.js';
import { Name, Features, Category_Setting, Public_Site } from '../shared/types.js';

const Shown_Limits = Public_Site.field_type('Limits');
// Each limit may only be lowered from the kit's own.
const Limits = record('Limit_Settings', {
  Comment: { type: Shown_Limits.field_type('Comment'), default: 5000 },
  Post: { type: Shown_Limits.field_type('Post'), default: 500 },
  Forum: { type: Shown_Limits.field_type('Forum'), default: 20000 },
  Mail: { type: Shown_Limits.field_type('Mail'), default: 50000 },
});
const Server = record('Server_Settings', {
  Origin: { type: string_type('Origin', { max: 200, pattern: /(https?:\/\/[a-z0-9.-]+(:[0-9]{1,5})?)?/ }), default: '' },
  Host: { type: string_type('Host', { min: 1, max: 100 }), default: '127.0.0.1' },
  Port: { type: Positive.subtype('Port', 1, 65535), default: 8000 },
  Behind_Proxy: { type: Boolean, default: false },
});

export const Site_Settings = record('Site_Settings', {
  Title: Public_Site.field_type('Title'),
  Tagline: { type: Public_Site.field_type('Tagline'), default: '' },
  Welcome: { type: Public_Site.field_type('Welcome'), default: '' },
  Footer: { type: Public_Site.field_type('Footer'), default: '' },
  Features: { type: Features, default: Features.make([]) },
  Open_Sign_Up: { type: Boolean, default: true },
  Admins: { type: list_type('Admins', Name, { max: 20 }), default: list_type('Admins', Name, { max: 20 }).make([]) },
  Categories: { type: list_type('Category_Settings', Category_Setting, { max: 100 }), default: list_type('Category_Settings', Category_Setting, { max: 100 }).make([]) },
  Limits: { type: Limits, default: Limits.make({}) },
  Max_Accounts: { type: Positive.subtype('Max_Accounts', 1, 1_000_000), default: 10_000 },
  Max_Items: { type: Positive.subtype('Max_Items', 1, 1_000_000), default: 100_000 },
  Server: { type: Server, default: Server.make({}) },
});

/** The settings in FOLDER/site.json. @param {string} folder */
export function read_site(folder) {
  const file = join(folder, 'site.json');
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`${file}: ${e instanceof SyntaxError ? `not JSON: ${e.message}` : 'cannot be read'}`);
  }
  if (data !== null && typeof data === 'object' && !Array.isArray(data)) delete data.$comment;
  const site = from_json(Site_Settings, data, 'site.json');
  if (site.Features.includes('Forum') && site.Categories.length === 0) {
    throw new Error('site.json: a forum needs at least one entry in Categories');
  }
  const keys = site.Categories.map((/** @type {any} */ c) => c.Key);
  if (new Set(keys).size !== keys.length) throw new Error('site.json: two categories have the same Key');
  return site;
}

/** What the page is told. @param {any} site */
export const public_of = (site) => Public_Site.make({
  Title: site.Title, Tagline: site.Tagline, Welcome: site.Welcome, Footer: site.Footer,
  Features: site.Features, Open_Sign_Up: site.Open_Sign_Up, Limits: Shown_Limits.make({ ...site.Limits }),
});


