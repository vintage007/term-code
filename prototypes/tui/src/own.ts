import { App, type Command, type Row } from './app.js';
import { graphemes } from './text.js';

const BOLD = 1, ITALIC = 2, UNDERLINE = 4;
const ATTRIBUTES = [[BOLD, '1'], [ITALIC, '3'], [UNDERLINE, '4']] as const;
const CONTINUATION = '';
const isSimple = (text: string) => text.length === 1 && text < '\u0300';
const ENTER_SCREEN = '\x1b[?1049h\x1b[2J', LEAVE_SCREEN = '\x1b[0m\x1b[?25h\x1b[?1049l';
const BEGIN_FRAME = '\x1b[?2026h\x1b[?25l', END_FRAME = '\x1b[?25h\x1b[?2026l';

/** How long we wait before treating a lone ESC character as the Escape key. */
const ESCAPE_TIMEOUT_MS = 50;

const truecolor = /^(truecolor|24bit)$/.test(process.env['COLORTERM'] ?? '');

interface Cell { text: string; fg: string; bg: string; attr: number }
const same = (a: Cell | undefined, b: Cell) => a !== undefined && a.text === b.text && a.fg === b.fg && a.bg === b.bg && a.attr === b.attr;

const colorCache = new Map<string, string>();
function colorCode(hex: string, base: 38 | 48): string {
	const key = base + hex;
	let code = colorCache.get(key);
	if (code === undefined) {
		const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
		code = truecolor ? `${base};2;${r};${g};${b}` : `${base};5;${to256(r, g, b)}`;
		colorCache.set(key, code);
	}
	return code;
}

function to256(r: number, g: number, b: number): number {
	if (Math.max(r, g, b) - Math.min(r, g, b) < 12) {
		const gray = Math.round(((r + g + b) / 3 - 8) / 10);
		if (gray >= 0 && gray < 24) { return 232 + gray; }
	}
	const level = (v: number) => v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.round((v - 35) / 40));
	return 16 + 36 * level(r) + 6 * level(g) + level(b);
}

/** A cell grid: compares the new frame with the previous one and sends only the differences. */
class Screen {
	private previous: Cell[][] = [];
	private next: Cell[][] = [];

	constructor(private readonly out: NodeJS.WriteStream) { }

	reset(): void { this.previous = []; }

	put(x: number, y: number, row: Row): void {
		const line = this.next[y] ??= [];
		for (const span of row) {
			const attr = (span.bold ? BOLD : 0) | (span.italic ? ITALIC : 0) | (span.underline ? UNDERLINE : 0);
			for (const g of graphemes(span.text)) {
				if (g.width === 0) { continue; }
				// The text color does not matter for a space, and leaving it out reduces the number of differences.
				line[x++] = { text: g.text, fg: g.text === ' ' ? '' : span.fg, bg: span.bg, attr };
				if (g.width === 2) { line[x++] = { text: CONTINUATION, fg: span.fg, bg: span.bg, attr }; }
			}
		}
	}

	flush(cursor: { x: number; y: number }): void {
		let out = BEGIN_FRAME + '\x1b[0m', fg = '', bg = '', attr = 0, atX = -1, atY = -1;
		this.next.forEach((line, y) => line.forEach((cell, x) => {
			if (cell.text === CONTINUATION || same(this.previous[y]?.[x], cell)) { return; }
			if (atY !== y || atX !== x) { out += `\x1b[${y + 1};${x + 1}H`; }
			const codes: string[] = [];
			if (cell.attr !== attr) { codes.push('0'); fg = bg = ''; for (const [bit, code] of ATTRIBUTES) { if (cell.attr & bit) { codes.push(code); } } attr = cell.attr; }
			if (cell.fg !== fg && cell.text !== ' ') { codes.push(colorCode(cell.fg, 38)); fg = cell.fg; }
			if (cell.bg !== bg) { codes.push(colorCode(cell.bg, 48)); bg = cell.bg; }
			if (codes.length) { out += `\x1b[${codes.join(';')}m`; }
			out += cell.text;
			// Terminals count the width of emoji and combining characters differently, so after them we set the cursor explicitly.
			atX = isSimple(cell.text) ? x + 1 : -1; atY = y;
		}));
		this.out.write(`${out}\x1b[${cursor.y + 1};${cursor.x + 1}H${END_FRAME}`);
		this.previous = this.next;
		this.next = [];
	}
}

const KEYS: Record<string, Command> = {
	'\x1b[A': 'up', '\x1b[B': 'down', '\x1b[C': 'right', '\x1b[D': 'left', '\x1b[5~': 'pageUp', '\x1b[6~': 'pageDown',
	'\r': 'enter', '\x7f': 'backspace', '\x02': 'toggleSidebar', '\x1b[6;5~': 'nextTab',
	// An Apple keyboard has no separate PageUp and PageDown.
	'\x1b[1;5A': 'pageUp', '\x1b[1;5B': 'pageDown', '\x1d': 'nextTab', '\x11': 'quit',
};

const app = await App.open(process.argv.slice(2));
const { stdin, stdout } = process;
const screen = new Screen(stdout);

function render(): void {
	const v = app.view();
	const editorX = 4 + (v.sideBar.length ? 30 : 0);
	v.activityBar.forEach((row, y) => screen.put(0, y, row));
	v.sideBar.forEach((row, y) => screen.put(4, y, row));
	screen.put(editorX, 0, v.tabs);
	screen.put(editorX, 1, v.breadcrumb);
	v.editor.forEach((row, i) => screen.put(editorX, 2 + i, row));
	screen.put(0, v.activityBar.length, v.statusBar);
	screen.flush(v.cursor);
}

let scheduled = false;
function schedule(): void {
	if (scheduled) { return; }
	scheduled = true;
	setImmediate(() => { scheduled = false; render(); });
}

let restored = false;
function restore(): void {
	if (restored) { return; }
	restored = true;
	stdout.write(LEAVE_SCREEN);
	stdin.setRawMode(false);
}
process.on('exit', restore);
for (const [signal, code] of [['SIGTERM', 143], ['SIGHUP', 129], ['SIGINT', 130]] as const) { process.on(signal, () => process.exit(code)); }
process.on('uncaughtException', error => { restore(); console.error(error); process.exit(1); });

stdin.setRawMode(true);
stdin.setEncoding('utf8');
let pending = '';
let escapeTimer: NodeJS.Timeout | undefined;
let escapeFlush: NodeJS.Immediate | undefined;

function handle(input: string): void {
	for (const [key] of input.matchAll(/\x1b\[[\d;]*[A-Za-z~]|[\s\S]/gu)) {
		const command = KEYS[key];
		if (command === 'quit') { process.exit(0); }
		if (command) { app.run(command); } else if (key >= ' ') { app.type(key); }
	}
	schedule();
}

stdin.on('data', (data: string) => {
	clearTimeout(escapeTimer);
	clearImmediate(escapeFlush);
	const input = pending + data;
	// The network may split a key sequence. We wait for the rest instead of typing it into the document.
	pending = /\x1b(\[[\d;]*)?$/.exec(input)?.[0] ?? '';
	if (pending) {
		// Long drawing may delay reading past the limit. `setImmediate` lets us first receive the data that is already waiting.
		escapeTimer = setTimeout(() => { escapeFlush = setImmediate(() => { const rest = pending; pending = ''; handle(rest); }); }, ESCAPE_TIMEOUT_MS);
	}
	handle(input.slice(0, input.length - pending.length));
});
stdout.on('resize', () => { app.resize(stdout.columns, stdout.rows); screen.reset(); stdout.write('\x1b[0m\x1b[2J'); render(); });
stdout.write(ENTER_SCREEN);
app.resize(stdout.columns, stdout.rows);
render();
