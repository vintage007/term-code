// Uruchamia każdy wariant w pseudoterminalu z emulatorem xterm i mierzy to, co widzi użytkownik.
import pty from 'node-pty';
import xterm from '@xterm/headless';
import unicode11 from '@xterm/addon-unicode11';
import { execFile, execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

export const FILES = ['out/projekt/src/textModel.ts', 'out/projekt/src/znaki.ts'];
export const KEY = { down: '\x1b[B', pageDown: '\x1b[6~', nextTab: '\x1b[6;5~', quit: '\x11' };
const TIMEOUT_MS = 4_000;

export function launch(file, args, { cols = 120, rows = 40, env = {} } = {}) {
	const term = new xterm.Terminal({ cols, rows, allowProposedApi: true });
	term.loadAddon(new unicode11.Unicode11Addon());
	term.unicode.activeVersion = '11';
	const child = pty.spawn(file, args, { cols, rows, name: 'xterm-256color', env: { PATH: process.env.PATH, HOME: process.env.HOME, LANG: 'en_US.UTF-8', TERM: 'xterm-256color', ...env } });
	const s = { term, child, bytes: 0, last: performance.now(), exit: undefined, check: undefined };
	child.onData(d => { s.bytes += Buffer.byteLength(d); term.write(d, () => { s.last = performance.now(); s.check?.(); }); });
	term.onData(d => child.write(d)); // odpowiedzi emulatora na zapytania programu
	child.onExit(e => { s.exit = e; s.check?.(); });
	s.row = y => term.buffer.active.getLine(term.buffer.active.viewportY + y)?.translateToString(true) ?? '';
	s.screen = () => Array.from({ length: term.rows }, (_, y) => s.row(y));
	s.until = (predicate, what) => new Promise((resolve, reject) => {
		const timer = setTimeout(() => { s.check = undefined; reject(new Error(`Brak: ${what}\n${s.screen().join('\n')}`)); }, TIMEOUT_MS);
		s.check = () => { if (predicate()) { clearTimeout(timer); s.check = undefined; resolve(performance.now()); } };
		s.check();
	});
	s.quiet = async (ms = 12) => { while (performance.now() - s.last < ms) { await new Promise(r => setTimeout(r, 3)); } };
	s.status = text => () => s.screen().some(line => line.includes(text));
	return s;
}

export function cells(s) {
	const out = [];
	for (let y = 0; y < s.term.rows; y++) {
		const line = s.term.buffer.active.getLine(s.term.buffer.active.viewportY + y);
		for (let x = 0; x < s.term.cols; x++) {
			const c = line.getCell(x);
			out.push([c.getChars() || ' ', c.getFgColorMode() + ':' + c.getFgColor(), c.getBgColorMode() + ':' + c.getBgColor(), c.isBold() ? 1 : 0, c.isItalic() ? 1 : 0, c.isUnderline() ? 1 : 0]);
		}
	}
	return out;
}

const pick = (values, q) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * q))];

export async function phase(s, count, key, expected) {
	const times = [], bytes = [];
	for (let i = 0; i < count; i++) {
		const before = s.bytes, start = performance.now();
		s.child.write(key(i));
		times.push(await s.until(s.status(expected(i)), expected(i)) - start);
		await s.quiet();
		bytes.push(s.bytes - before);
	}
	return { median: +pick(times, 0.5).toFixed(1), p95: +pick(times, 0.95).toFixed(1), bytes: pick(bytes, 0.5) };
}

export async function measure(variant, size) {
	const start = performance.now();
	const s = launch(process.execPath, [`out/${variant}.mjs`, ...FILES], { ...size, env: { COLORTERM: 'truecolor' } });
	const startup = Math.round(await s.until(s.status('Ln 1, Col 1'), 'pierwsza klatka') - start);
	await s.quiet(60);
	const firstFrame = s.bytes, first = cells(s), rows = s.term.rows;
	const move = await phase(s, rows - 5, () => KEY.down, i => `Ln ${i + 2}, Col 1 `);
	const scroll = await phase(s, 80, () => KEY.down, i => `Ln ${rows - 3 + i}, Col 1 `);
	const type = await phase(s, 60, i => 'abc'[i % 3], i => `Col ${i + 2} `);
	const line = rows - 3 + 79;
	const page = await phase(s, 20, () => KEY.pageDown, i => `Ln ${line + (i + 1) * (rows - 3)}, `);
	const last = cells(s);
	const rss = Math.round(+execFileSync('ps', ['-o', 'rss=', '-p', String(s.child.pid)]) / 1024);
	s.child.write(KEY.quit);
	await s.until(() => s.exit, 'zakończenie');
	return { startup, firstFrame, rss, move, scroll, type, page, first, last, exit: s.exit.exitCode, restored: s.term.buffer.active.type === 'normal' && !s.term._core.coreService.isCursorHidden };
}

async function killed(variant, signal) {
	const s = launch(process.execPath, [`out/${variant}.mjs`, ...FILES], { env: { COLORTERM: 'truecolor' } });
	await s.until(s.status('Ln 1, Col 1'), 'pierwsza klatka');
	await s.quiet(60);
	process.kill(s.child.pid, signal);
	await s.until(() => s.exit, 'zakończenie');
	return s.term.buffer.active.type === 'normal' && !s.term._core.coreService.isCursorHidden;
}

/** Osobny proces, żeby emulator jednego wariantu nie opóźniał pomiaru drugiego. */
function worker(variant, size) {
	return new Promise((resolve, reject) => execFile(process.execPath, [new URL('bench-worker.mjs', import.meta.url).pathname, variant, JSON.stringify(size)], { maxBuffer: 1 << 28 },
		(error, stdout, stderr) => error ? reject(new Error(stderr || error.message)) : resolve(JSON.parse(stdout))));
}

/** Kolor tekstu spacji jest niewidoczny, więc nie liczy się jako różnica. */
const visible = ([text, fg, ...rest]) => [text, text === ' ' ? '' : fg, ...rest].join();
const diff = (a, b) => a.reduce((n, c, i) => n + (visible(c) === visible(b[i]) ? 0 : 1), 0);
const SIZES = { '120x40': { cols: 120, rows: 40 }, '200x55': { cols: 200, rows: 55 }, '80x24': { cols: 80, rows: 24 } };
export const VARIANTS = ['own', 'ink', 'tk'];

function print(v, r, own) {
	const p = x => `${x.median}/${x.p95} ms, ${x.bytes} B`;
	console.log(`${v.padEnd(4)} start ${r.startup} ms | pierwsza klatka ${r.firstFrame} B | RAM ${r.rss} MB | kursor ${p(r.move)} | przewijanie ${p(r.scroll)} | pisanie ${p(r.type)} | strona ${p(r.page)}`);
	console.log(`     kod wyjścia ${r.exit}, terminal przywrócony: ${r.restored}, komórki inne niż w own: ${diff(own.first, r.first)} na starcie, ${diff(own.last, r.last)} na końcu`);
}

if (process.argv[1] === import.meta.filename) {
	// Każdy wariant zajmuje jeden rdzeń na program i jeden na emulator, więc trzy naraz sobie nie przeszkadzają.
	const report = {};
	for (const [name, size] of Object.entries(SIZES)) {
		const settled = await Promise.allSettled(VARIANTS.map(v => worker(v, size)));
		console.log(`\n## ${name}`);
		settled.forEach((r, i) => {
			if (r.status === 'rejected') { console.log(VARIANTS[i], 'BŁĄD', String(r.reason).slice(0, 1500)); return; }
			print(VARIANTS[i], r.value, settled[0].value ?? r.value);
			const { first, last, ...rest } = r.value;
			report[`${name} ${VARIANTS[i]}`] = rest;
		});
	}
	console.log('\n## Terminal przywrócony po sygnale');
	const signals = await Promise.allSettled(VARIANTS.flatMap(v => ['SIGTERM', 'SIGHUP'].map(async s => `${v} ${s}: ${await killed(v, s)}`)));
	console.log(signals.map(r => r.value ?? `BŁĄD ${String(r.reason).slice(0, 200)}`).join(' | '));
	writeFileSync('out/bench.json', JSON.stringify(report, null, '\t'));
	process.exit(0);
}
