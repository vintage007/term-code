import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { KEY, MOUSE, withApp, type App } from './harness.js';

const CUT = KEY.ctrl('x'),
	COPY = KEY.ctrl('c'),
	PASTE = KEY.ctrl('v'),
	/** The notation from extended keys. An ordinary Escape together with the next key means `Alt`. */
	ESCAPE = '\x1b[27u',
	TAB_LEFT = KEY.ctrl('k') + KEY.shiftLeft,
	TAB_RIGHT = KEY.ctrl('k') + KEY.shiftRight;
const project = { 'docs/plan.md': 'plan\n', 'src/a.ts': 'const a = 1;\n', 'plik.txt': 'raz\n' };

const text = (app: App): string => app.screen.join('\n');
const has =
	(app: App, ...parts: string[]) =>
	(): boolean =>
		parts.every(part => text(app).includes(part));
const hasNot = (app: App, part: string) => (): boolean => !text(app).includes(part);
const read = (file: string): string => fs.readFileSync(file, 'utf8');
const open = (name: string): string => KEY.ctrl('p') + name + KEY.enter;
/** A position in the tree, because the same name may also be on a tab and in a question. */
const inTree = (app: App, name: string): { x: number; y: number } => {
	const y = app.screen.findIndex((line, i) => i > 2 && line.slice(4, 30).trim().split(/\s+/).at(-1) === name);
	assert.ok(y > 0, `Not in the tree: ${name}\n${text(app)}`);
	return { x: app.screen[y]!.indexOf(name), y };
};
const isInTree = (app: App, name: string, indent: number) => (): boolean =>
	app.screen.some((line, i) => i > 2 && line.slice(4, 30).trimEnd().endsWith(name) && line.indexOf(name) === indent);
const isCut = (app: App, name: string) => (): boolean => {
	const { x, y } = inTree(app, name);
	return app.isDim(x, y);
};
/** Names in the root folder and in a first-level folder start here. */
const TOP = 8,
	NESTED = 10;

describe('moving files with the keyboard', { concurrency: 4 }, () => {
	it('Ctrl+X and Ctrl+V move an open file and keep the unsaved changes', () =>
		withApp(project, async (app, { file }) => {
			await app.press(open('plik.txt'), 'Ln 1, Col 1');
			await app.press('XY', /1 {2}XYraz/);
			await app.press(KEY.showExplorer + CUT + KEY.up + PASTE, isInTree(app, 'plik.txt', NESTED), 'file in an expanded folder');
			assert.equal(read(file('src/plik.txt')), 'raz\n');
			assert.ok(!fs.existsSync(file('plik.txt')));
			await app.press(KEY.ctrl('s'), /plik\.txt ×/);
			assert.equal(read(file('src/plik.txt')), 'XYraz\n');
			assert.ok(!fs.existsSync(file('plik.txt')), 'saving does not bring back the old location');
			await app.press(PASTE, /projekt › src › plik\.txt|src › plik\.txt/, 'a second paste does nothing');
			assert.deepEqual(fs.readdirSync(file('src')).sort(), ['a.ts', 'plik.txt']);
		}));

	it('moves a folder to the root one, and Escape cancels the cut', () =>
		withApp({ 'a/b/c.txt': 'raz\n', 'z.txt': '' }, async (app, { file }) => {
			await app.until('z.txt');
			await app.press(KEY.right, isInTree(app, 'b', NESTED));
			await app.press(KEY.down + KEY.right, 'c.txt');
			await app.press(CUT, isCut(app, 'b'), 'a cut item is dimmed');
			await app.press(KEY.escape, () => !isCut(app, 'b')());
			await app.press(KEY.up + PASTE + KEY.down + CUT, isCut(app, 'b'));
			assert.ok(fs.existsSync(file('a/b/c.txt')), 'after canceling there is nothing to paste');
			await app.press(KEY.up + KEY.up + PASTE, () => fs.existsSync(file('b/c.txt')));
			await app.until(isInTree(app, 'c.txt', NESTED), 'an expanded folder stays expanded');
			assert.deepEqual(fs.readdirSync(file('a')), []);
		}));

	it('does not paste a folder into itself', () =>
		withApp({ 'a/b/c.txt': '' }, async (app, { file }) => {
			await app.until(' a ');
			await app.press(KEY.right, isInTree(app, 'b', NESTED));
			await app.press(CUT + KEY.down + PASTE, 'File to paste is an ancestor');
			assert.ok(fs.existsSync(file('a/b/c.txt')));
		}));

	it('asks before it replaces a file and warns about unsaved changes', () =>
		withApp({ 'src/a.txt': 'stary\n', 'a.txt': 'nowy\n' }, async (app, { file }) => {
			await app.press(open('src/a.txt'), /1 {2}stary/);
			await app.press('X', /1 {2}Xstary/);
			await app.press(KEY.showExplorer + KEY.end + CUT + KEY.up + PASTE, has(app, "with the name 'a.txt' already", '[Replace]'));
			assert.match(text(app), /Unsaved changes in replaced/);
			await app.press(KEY.escape, hasNot(app, '[Replace]'));
			assert.equal(read(file('a.txt')), 'nowy\n');
			assert.match(app.tabs, /a\.txt ●/, 'canceling changes nothing');
			await app.press(KEY.end + CUT + KEY.up + PASTE, '[Replace]');
			await app.press(
				KEY.enter,
				() => !app.tabs.includes('a.txt') && !text(app).includes('[Replace]'),
				'the tab of the replaced one disappears',
			);
			assert.equal(read(file('src/a.txt')), 'nowy\n');
			assert.ok(!fs.existsSync(file('a.txt')));
		}));

	const nested = { 'cel/kat/wspolny.txt': 'stary', 'cel/kat/w/x.txt': 'x', 'kat/wspolny.txt': 'nowy', 'kat/w/y.txt': 'y' };
	it('merges folders with the same name', () =>
		withApp(nested, async (app, { file }) => {
			await app.press(open('kat/w/y.txt'), /1 {2}y/);
			await app.press(KEY.showExplorer + KEY.end + KEY.left + KEY.left + CUT, isCut(app, 'kat'));
			await app.press(KEY.home + PASTE, has(app, 'merge or replace', '[Merge]'));
			await app.press(KEY.enter, /cel › kat › w › y\.txt/, 'the tab knows the new location');
			await app.until(() => !fs.existsSync(file('kat')), 'the empty source folder disappears at the end');
			assert.equal(read(file('cel/kat/wspolny.txt')), 'nowy');
			assert.equal(read(file('cel/kat/w/x.txt')), 'x');
			assert.equal(read(file('cel/kat/w/y.txt')), 'y');
		}));

	it('or replaces the whole folder', () =>
		withApp(nested, async (app, { file }) => {
			await app.until('kat');
			await app.press(KEY.end + CUT + KEY.home + PASTE, '[Merge]');
			await app.press(KEY.right + KEY.enter, hasNot(app, 'Merge'));
			await app.until(isInTree(app, 'kat', NESTED));
			assert.deepEqual(fs.readdirSync(file('cel/kat/w')), ['y.txt']);
			assert.ok(!fs.existsSync(file('kat')));
		}));

	it('says why it did not move', { skip: process.getuid?.() === 0 }, () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			fs.chmodSync(file('docs'), 0o500);
			try {
				await app.press(KEY.end + CUT + KEY.home + PASTE, "Unable to move 'plik.txt'");
				assert.ok(fs.existsSync(file('plik.txt')));
			} finally {
				fs.chmodSync(file('docs'), 0o700);
			}
		}),
	);
});

describe('copying files', { concurrency: 4 }, () => {
	it('pastes many times, and changes a taken name', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(KEY.end + COPY + KEY.up + PASTE, isInTree(app, 'plik.txt', NESTED));
			await app.press(PASTE, isInTree(app, 'plik copy.txt', NESTED), 'the copy is selected, so the next one goes next to it');
			await app.press(PASTE, isInTree(app, 'plik copy 2.txt', NESTED));
			assert.deepEqual(fs.readdirSync(file('src')).sort(), ['a.ts', 'plik copy 2.txt', 'plik copy.txt', 'plik.txt']);
			assert.equal(read(file('src/plik copy 2.txt')), 'raz\n');
			assert.equal(read(file('plik.txt')), 'raz\n', 'the original stays');
			await app.press(KEY.enter, /1 {2}raz/, 'only Enter opens it');
			assert.match(app.tabs, /│▎plik copy 2\.txt × +$/);
		}));

	it('pasting at the same place duplicates a file and a folder', () =>
		withApp(project, async (app, { file }) => {
			await app.press(open('src/a.ts'), /const a/);
			await app.press('X', /a\.ts ●/);
			await app.press(KEY.showExplorer + COPY + PASTE, isInTree(app, 'a copy.ts', NESTED));
			assert.equal(read(file('src/a copy.ts')), project['src/a.ts'], 'a copy of the file from disk, without unsaved changes');
			await app.press(KEY.left + COPY + PASTE, isInTree(app, 'src copy', TOP));
			assert.deepEqual(fs.readdirSync(file('src copy')).sort(), ['a copy.ts', 'a.ts']);
			assert.match(app.tabs, /│▎a\.ts ● +$/, 'the tab stays with the original');
		}));

	it('a shortcut right after opening a file waits until the Explorer selects it', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(open('src/a.ts') + KEY.showExplorer + COPY + PASTE, isInTree(app, 'a copy.ts', NESTED));
			assert.ok(!fs.existsSync(file('docs copy')), 'does not concern the first item of the list');
		}));

	it('pastes also after another folder is opened', () =>
		withApp(project, async (app, { file, root }) => {
			const other = path.join(root, 'drugi');
			fs.mkdirSync(other);
			fs.writeFileSync(path.join(other, 'inny.txt'), '');
			await app.until('plik.txt');
			await app.press(KEY.home + COPY + KEY.ctrl('k') + KEY.ctrl('o'), 'Enter: Open');
			await app.press('drugi' + KEY.enter, /drugi\/ +│/);
			await app.press(KEY.enter, 'DRUGI');
			await app.press(PASTE, isInTree(app, 'docs', TOP));
			assert.equal(read(path.join(other, 'docs/plan.md')), 'plan\n');
			assert.ok(fs.existsSync(file('docs/plan.md')));
		}));

	it('Escape does not forget a copy, and a cut replaces it', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(KEY.end + CUT, isCut(app, 'plik.txt'));
			await app.press(COPY, () => !isCut(app, 'plik.txt')(), 'a copied one is not dimmed');
			await app.press(ESCAPE + KEY.up + PASTE, isInTree(app, 'plik.txt', NESTED));
			assert.ok(fs.existsSync(file('plik.txt')));
		}));

	it('does not copy a folder into itself', () =>
		withApp({ 'a/b/c.txt': '' }, async (app, { file }) => {
			await app.until(' a ');
			await app.press(KEY.right, isInTree(app, 'b', NESTED));
			await app.press(KEY.home + COPY + KEY.down + PASTE, 'File to paste is an ancestor');
			assert.deepEqual(fs.readdirSync(file('a/b')), ['c.txt']);
		}));

	it('from the menu, and describes an error', { skip: process.getuid?.() === 0 }, () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			fs.chmodSync(file('plik.txt'), 0o000);
			await app.press(MOUSE.rightClick(inTree(app, 'plik.txt')), /Copy +Ctrl\+C/);
			await app.press(MOUSE.click(app.find('Copy ')), hasNot(app, 'Ctrl+V'));
			await app.press(MOUSE.rightClick(inTree(app, 'docs')), /Paste +Ctrl\+V/);
			await app.press(MOUSE.click(app.find('Paste')), "Unable to copy 'plik.txt'");
			assert.deepEqual(fs.readdirSync(file('docs')), ['plan.md'], 'without an incomplete copy');
		}),
	);
});

describe('moving files with the mouse', { concurrency: 4 }, () => {
	it('drops onto a folder, after a question', () =>
		withApp(project, async (app, { file }) => {
			await app.press(open('plik.txt'), 'Ln 1, Col 1');
			const from = inTree(app, 'plik.txt'),
				to = inTree(app, 'src'),
				background = app.color(to.x, to.y).bg;
			await app.press(MOUSE.press(from) + MOUSE.drag(to), "Move 'plik.txt' into 'src'", 'the status bar describes the effect');
			assert.notEqual(app.color(to.x, to.y).bg, background, 'the folder is highlighted');
			await app.press(MOUSE.release(to), has(app, "move 'plik.txt' into 'src'?", '[Move]'));
			await app.press(KEY.escape, hasNot(app, '[Move]'));
			assert.ok(fs.existsSync(file('plik.txt')), 'Escape cancels');
			await app.press(MOUSE.select(from, to), '[Move]');
			await app.press(MOUSE.click(app.find('[Move]', 2)), /src › plik\.txt/);
			await app.until(isInTree(app, 'plik.txt', NESTED));
			assert.equal(read(file('src/plik.txt')), 'raz\n');
			assert.ok(!fs.existsSync(file('plik.txt')));
			assert.match(app.tabs, /plik\.txt ×/);
		}));

	it('stopping over a folder expands it, and an empty area is the root folder', () =>
		withApp({ 'docs/w/plan.md': 'plan\n', 'plik.txt': 'raz\n' }, async (app, { file }) => {
			await app.until('plik.txt');
			app.send(MOUSE.press(inTree(app, 'plik.txt')) + MOUSE.drag(inTree(app, 'docs')));
			await app.until(isInTree(app, 'w', NESTED), 'docs expands by itself');
			const inner = inTree(app, 'w');
			await app.press(MOUSE.drag(inner), "into 'w'");
			await app.press(MOUSE.release(inner), '[Move]');
			await app.press(KEY.enter, () => fs.existsSync(file('docs/w/plik.txt')) && isInTree(app, 'plik.txt', NESTED + 2)());
			await app.press(MOUSE.select(inTree(app, 'plik.txt'), { x: 10, y: 20 }), "into 'projekt'?");
			await app.press(KEY.enter, isInTree(app, 'plik.txt', TOP));
			assert.equal(read(file('plik.txt')), 'raz\n');
		}));

	it('Escape during a drag cancels, and outside the tree nothing happens', () =>
		withApp(project, async (app, { file }) => {
			await app.press(open('plik.txt'), 'Ln 1, Col 1');
			const from = inTree(app, 'plik.txt'),
				to = inTree(app, 'src');
			await app.press(MOUSE.press(from) + MOUSE.drag(to), "Move 'plik.txt'");
			await app.press(KEY.escape, hasNot(app, "Move 'plik.txt'"));
			await app.press(MOUSE.release(to) + MOUSE.select(from, { x: 60, y: 10 }) + KEY.showExplorer + 'Z', /1 {2}Zraz/);
			assert.ok(fs.existsSync(file('plik.txt')));
		}));

	it('scrolls the list at its edge', () =>
		withApp(
			Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`f${String(i).padStart(2, '0')}.txt`, ''])),
			async app => {
				await app.until('f10.txt');
				const last = { x: 10, y: 22 };
				app.send(MOUSE.press(inTree(app, 'f10.txt')) + MOUSE.drag(last));
				await app.until('f39.txt', 'scrolls to the end although the mouse stands still');
				app.send(MOUSE.drag({ x: 10, y: 3 }));
				await app.until('f00.txt', 'and back');
			},
			{ cols: 80, rows: 24 },
		));

	it('items in the menu and a name with control characters', () =>
		withApp({ 'kat/a.txt': '', 'zly\x1b[2J.txt': 'raz' }, async (app, { file }) => {
			await app.until('zly␛[2J.txt');
			await app.press(MOUSE.rightClick(app.find('zly␛')), 'Paste');
			await app.press(MOUSE.click(app.find('Cut')), hasNot(app, 'Paste'));
			await app.press(MOUSE.rightClick(inTree(app, 'kat')), 'Paste');
			await app.press(MOUSE.click(app.find('Paste')), () => fs.existsSync(file('kat/zly\x1b[2J.txt')));
			await app.until(isInTree(app, 'zly␛[2J.txt', NESTED));
			await app.press(MOUSE.select(app.find('zly␛'), { x: 10, y: 20 }), "move 'zly␛[2J.txt' into");
		}));
});

describe('moving tabs', { concurrency: 4 }, () => {
	const files = { 'a.txt': 'raz\n', 'b.txt': 'dwa\n', 'c.txt': 'trzy\n' };
	const order = (app: App): string => [...app.tabs.matchAll(/([a-z])\.txt/g)].map(match => match[1]).join('');
	const openAll = async (app: App): Promise<void> => {
		await app.until('c.txt');
		await app.press(open('a.txt'), /1 {2}raz/);
		await app.press(open('b.txt'), /1 {2}dwa/);
		await app.press(open('c.txt'), /1 {2}trzy/);
	};
	const tab = (app: App, name: string, dx = 0): { x: number; y: number } => ({ x: app.tabs.indexOf(name) + dx, y: 1 });

	it('with the keyboard moves the active one and stops at the end of the bar', () =>
		withApp(files, async app => {
			await openAll(app);
			await app.press(TAB_LEFT, () => order(app) === 'acb');
			await app.press(TAB_LEFT + TAB_LEFT, () => order(app) === 'cab', 'it is not possible to go further');
			await app.press(TAB_RIGHT + 'X', () => order(app) === 'acb' && has(app, 'Xtrzy')(), 'typing goes to the same tab');
			await app.press(KEY.ctrlShiftPageDown, () => order(app) === 'abc', 'shortcut from VS Code');
			await app.press(KEY.alt('1') + KEY.f1 + 'move editor right' + KEY.enter, () => order(app) === 'bac', 'from the palette');
		}));

	it('with the mouse drags to the place of another tab', () =>
		withApp(files, async app => {
			await openAll(app);
			await app.press(
				MOUSE.press(tab(app, 'a.txt')) + MOUSE.drag(tab(app, 'b.txt')),
				/a\.txt × +b\.txt × ┃c\.txt/,
				'the sign shows the place',
			);
			assert.match(text(app), /1 {2}raz/, 'a press shows the tab');
			await app.press(MOUSE.release(tab(app, 'b.txt')), () => order(app) === 'bac' && !app.tabs.includes('┃'));
			await app.press(
				MOUSE.select(tab(app, 'b.txt'), { x: 95, y: 1 }),
				() => order(app) === 'acb',
				'the empty space is the end of the bar',
			);
			await app.press(MOUSE.select(tab(app, 'b.txt'), tab(app, 'a.txt', 6)), () => order(app) === 'bac', 'the × of another tab works too');
			await app.press(MOUSE.press(tab(app, 'c.txt')) + MOUSE.drag(tab(app, 'b.txt')), /┃b\.txt/);
			await app.press(KEY.escape, () => !app.tabs.includes('┃'));
			await app.press(MOUSE.release(tab(app, 'b.txt')) + 'Y', 'Ytrzy');
			assert.equal(order(app), 'bac', 'Escape cancels');
		}));
});
