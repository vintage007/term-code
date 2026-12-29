// Skróty zastępcze dla klawiatury Apple w wariancie `own`.
import { FILES, launch } from './bench.mjs';

const s = launch(process.execPath, ['out/own.mjs', ...FILES], { cols: 80, rows: 24 });
const step = async (name, key, predicate) => { s.child.write(key); await s.until(predicate, name); console.log('ok', name); };
await s.until(s.status('Ln 1, Col 1 '), 'pierwsza klatka');
await step('Ctrl+↓ strona w dół', '\x1b[1;5B', s.status('Ln 22, Col 1 '));
await step('Ctrl+↑ strona w górę', '\x1b[1;5A', s.status('Ln 1, Col 1 '));
await step('Ctrl+] następna karta', '\x1d', () => s.row(1).includes('znaki.ts'));
await step('plik bez zmian', '\x1d', () => s.row(0).includes('textModel.ts ×') && s.row(1).includes('textModel.ts'));
s.child.kill();
process.exit(0);
