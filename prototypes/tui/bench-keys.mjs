// Substitute shortcuts for an Apple keyboard in the `own` variant.
import { FILES, launch } from './bench.mjs';

const s = launch(process.execPath, ['out/own.mjs', ...FILES], { cols: 80, rows: 24 });
const step = async (name, key, predicate) => { s.child.write(key); await s.until(predicate, name); console.log('ok', name); };
await s.until(s.status('Ln 1, Col 1 '), 'first frame');
await step('Ctrl+↓ page down', '\x1b[1;5B', s.status('Ln 22, Col 1 '));
await step('Ctrl+↑ page up', '\x1b[1;5A', s.status('Ln 1, Col 1 '));
await step('Ctrl+] next tab', '\x1d', () => s.row(1).includes('znaki.ts'));
await step('file unchanged', '\x1d', () => s.row(0).includes('textModel.ts ×') && s.row(1).includes('textModel.ts'));
s.child.kill();
process.exit(0);
