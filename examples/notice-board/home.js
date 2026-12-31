import { lock_builtins } from './firmamentum/index.js';
import { start_header } from './site.js';
import { start_board } from './board.js';

lock_builtins();
start_header(document.getElementById('header'), 'Home');
start_board(document.getElementById('board'));
