// Saves a variant's screen as HTML, to look at the colors without a terminal.
import { writeFileSync } from 'node:fs';
import { FILES, KEY, launch } from './bench.mjs';

const variant = process.argv[2] ?? 'own';
const s = launch(process.execPath, [`out/${variant}.mjs`, ...FILES], { cols: 130, rows: 38, env: { COLORTERM: 'truecolor' } });
await s.until(s.status('Ln 1, Col 1'), 'first frame');
s.child.write(KEY.pageDown.repeat(4) + KEY.down.repeat(9));
await s.quiet(150);
const hex = n => '#' + n.toString(16).padStart(6, '0');
let html = '';
for (let y = 0; y < s.term.rows; y++) {
	const line = s.term.buffer.active.getLine(y);
	for (let x = 0; x < s.term.cols; x++) {
		const c = line.getCell(x);
		if (c.getWidth() === 0) { continue; }
		const text = (c.getChars() || ' ').replace(/[&<]/g, m => `&#${m.charCodeAt(0)};`);
		html += `<i style="color:${c.isFgRGB() ? hex(c.getFgColor()) : '#ccc'};background:${c.isBgRGB() ? hex(c.getBgColor()) : '#000'}">${text}</i>`;
	}
	html += '\n';
}
writeFileSync('out/shot.html', `<meta charset="utf-8"><style>body{margin:0;background:#121314}pre{margin:0;font:14px/18px Menlo,monospace}i{font-style:normal;display:inline-block;height:18px;width:8.43px;overflow:hidden;vertical-align:top}</style><pre>${html}</pre>`);
process.exit(0);
