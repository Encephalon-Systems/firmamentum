import { lock_builtins } from './firmamentum/index.js';
import { start_header } from './site.js';

lock_builtins();
start_header(document.getElementById('header'), 'About');
