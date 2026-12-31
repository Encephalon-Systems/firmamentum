// A development server for a Firmamentum site, under the strict policy.
//
//   node tools/serve.mjs examples/notice-board [port]
//
// Serves the folder at / and the library at /firmamentum/, on this
// computer only (127.0.0.1). Not for the open internet: see docs/GUIDE.md.

import { make_server } from './server.mjs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const root = fileURLToPath(new URL('..', import.meta.url));
const site = process.argv[2];
const port = Number(process.argv[3] ?? 8000);
if (!site || !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('usage: node tools/serve.mjs <site folder> [port]');
  process.exit(2);
}
const server = make_server({ '/': site, '/firmamentum/': join(root, 'src') });
server.listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/  (Ctrl+C to stop)`));
