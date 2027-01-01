import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { stopsDrawing } from './gitHarness.js';
import { KEY, withApp, type App } from './harness.js';

const FILES = 'Search files by name';
const isOpen = (app: App): boolean => app.screen[0]!.includes('┌');
const closed = (app: App) => (): boolean => !isOpen(app);
/** The text of the list lines without the frame and the text field. */
const list = (app: App): string[] => {
	const end = app.screen.findIndex(line => line.includes('└'));
	return app.screen.slice(2, end).map(line => line.replace(/^.*?│ /, '').replace(/ │.*$/, ''));
};
const project = {
	'src/panel.ts': 'const panel = 1;\nconst drugi = 2;\nconst trzeci = 3;\n',
	'src/lista.ts': 'lista\n',
	'README.md': '# Projekt\n',
	'.gitignore': 'wynik\n',
	'wynik/panel.log': 'dziennik\n',
};

describe('command palette', { concurrency: 4 }, () => {
	it('filters commands, shows shortcuts and runs the chosen one', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.f1, 'File: Save All');
			await app.press('file: save', () => list(app).length === 4, 'three save commands and the auto save switch');
			assert.match(list(app)[0]!, /^File: Save +Ctrl\+S$/);
			await app.press(KEY.escape, closed(app), 'Escape closes');
			await app.press(KEY.ctrl('p') + 'panel.ts' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X', /panel\.ts ●/);
			await app.press(KEY.f1 + 'file save' + KEY.enter, /panel\.ts ×/);
			assert.match(fs.readFileSync(file('src/panel.ts'), 'utf8'), /^Xconst panel/);
			await app.press(KEY.f1, 'recently used', 'the most recently used command is first');
			assert.match(list(app)[0]!, /^File: Save +Ctrl\+S +recently used$/);
		}));

	it('runs editor actions available only from the palette', () =>
		withApp(
			{ 'a.txt': 'zażółć\n' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('a') + KEY.f1 + 'uppercase' + KEY.enter, 'ZAŻÓŁĆ');
				await app.press(KEY.f1 + 'nie ma takiego polecenia', 'No matching commands');
				app.send(KEY.enter);
				await app.press(KEY.escape, closed(app), 'Enter without a result does nothing');
			},
			{ target: 'a.txt' },
		));

	it('a command from the palette may ask for a value', () =>
		withApp(
			{ 'a.txt': '\traz\n' },
			async app => {
				await app.until('Tab Size: 4');
				await app.press(KEY.f1 + 'indent using spaces' + KEY.enter, 'Select Tab Size for Current File');
				await app.press('2' + KEY.enter, 'Spaces: 2');
			},
			{ target: 'a.txt' },
		));

	it('the arrows wrap around the ends of the list, and Ctrl+Shift+] scrolls by a page', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f1, 'Add Line Comment');
				await app.press(KEY.up, 'View: Toggle Primary Side Bar', 'up from the first to the last');
				await app.press(KEY.down, 'Add Line Comment');
				await app.press(KEY.pageDown + KEY.pageDown, () => !app.screen.join('').includes('Add Line Comment'), 'next page');
			},
			{ target: 'a.txt' },
		));

	it("the text field has the editor's shortcuts", () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			await app.press(KEY.f1 + 'jeden dwa', '>jeden dwa');
			await app.press('\x1b[127;5u', /│ >jeden +│/, 'Ctrl+Backspace deletes a word');
			await app.press(KEY.ctrl('a') + 'a.t', /│ a\.t +│/, 'deleting > switches to files');
			await app.until('file results');
			await app.press(KEY.ctrl('z'), />jeden/, 'Ctrl+Z undoes');
			await app.press('>dwa', /│ >dwa +│/, 'undo restored the selection too');
			await app.press(KEY.ctrl('a') + KEY.paste('>file\nsave'), '>filesave', 'pasting does not add lines');
		}));
});

describe('quick open', { concurrency: 4 }, () => {
	it('opens a file at the given line, without waiting between keys', () =>
		withApp(project, async app => {
			await app.until('README.md');
			await app.press(KEY.ctrl('p') + 'pan:2:7' + KEY.enter + 'Y', 'const Ydrugi');
			assert.match(app.status, /Ln 2, Col 8/);
		}));

	it('shows matching files, skips ignored ones, and always opens a typed path', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p'), FILES);
			await app.press('panel', 'file results');
			assert.deepEqual(
				list(app).map(line => line.replace(/ +file results/, '')),
				['panel.ts  src'],
			);
			await app.press(KEY.ctrl('a') + 'wynik/panel.log' + KEY.enter, /1 {2}dziennik/);
			await app.press(KEY.ctrl('p') + file('README.md') + KEY.enter, /1 {2}# Projekt/);
		}));

	it('remembers recently opened files, also closed ones, and pressing Ctrl+P again goes to the next', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'panel' + KEY.enter, /1 {2}const panel/);
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press('X' + KEY.ctrl('s'), () => fs.readFileSync(file('src/lista.ts'), 'utf8').startsWith('X'), 'saved file');
			// The disk also reports the program's own saving.
			await stopsDrawing(app);
			await app.press(KEY.ctrl('w'), /1 {2}const panel/);
			await app.press(KEY.ctrl('p'), 'recently opened');
			assert.deepEqual(
				list(app).map(line => line.split(' ')[0]),
				['panel.ts', 'lista.ts'],
			);
			await app.press(KEY.ctrl('p') + KEY.enter, /1 {2}Xlista/);
		}));

	it('finds a file that another program created a moment ago', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'nowy', 'No matching results');
			await app.press(KEY.escape, closed(app));
			for (const name of ['nowy-1.ts', 'nowy-2.ts', 'nowy-3.ts']) {
				fs.writeFileSync(file(name), name);
				await app.press(KEY.ctrl('p') + name + KEY.enter, `1  ${name}`);
			}
		}));

	it('forgets recently opened files that another program moved or deleted', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('p') + 'panel' + KEY.enter, /1 {2}const panel/);
			await app.press(KEY.ctrl('w'), /1 {2}lista/);
			await app.press(KEY.ctrl('w'), 'Show All Commands');
			// Watching files on macOS starts with a delay.
			await new Promise(resolve => setTimeout(resolve, 300));
			fs.renameSync(file('src/lista.ts'), file('lista.ts'));
			fs.rmSync(file('src/panel.ts'));
			await app.until(
				() => !app.screen.some(line => line.includes('panel.ts')) && app.screen.some(line => /^.{8}lista\.ts/.test(line)),
				'changes in the Explorer',
			);
			await app.press(KEY.ctrl('p'), FILES);
			assert.ok(!app.screen.join('').includes('recently opened'));
			// Until then the new list of files is ready. The previous one still has the file in its old place.
			await stopsDrawing(app);
			await app.press('lista' + KEY.enter, /1 {2}lista/);
			assert.doesNotMatch(app.output, /File not found/);
		}));

	it('says that a file from the history no longer exists', () =>
		withApp(project, async (app, { root }) => {
			// The program does not watch the folders outside the project, so it learns about the deletion only when opening.
			const other = path.join(root, 'lista.ts');
			fs.writeFileSync(other, 'lista');
			await app.press(KEY.ctrl('p') + other + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('w'), () => !app.tabs.includes('lista.ts'));
			fs.rmSync(other);
			await app.press(KEY.ctrl('p') + KEY.enter, "Unable to open 'lista.ts': File not found");
			await app.press(KEY.escape, () => !app.screen.join('').includes('File not found'));
			await app.press(KEY.ctrl('p'), FILES);
			assert.ok(!app.screen.join('').includes('recently opened'));
		}));

	it('works without an open folder', () =>
		withApp(
			{ 'a.txt': 'raz', 'b.txt': 'dwa' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('p') + 'b.t', 'No matching results');
				await app.press(KEY.ctrl('a') + file('b.txt') + KEY.enter, /1 {2}dwa/);
			},
			{ target: 'a.txt' },
		));

	it('shows control characters in a name instead of executing them', () =>
		withApp({ 'zly\x1b[2J.txt': 'raz' }, async app => {
			await app.press(KEY.ctrl('p') + 'zly', 'file results');
			assert.match(list(app)[0]!, /^zly␛\[2J\.txt/);
			await app.press(KEY.enter, /1 {2}raz/);
		}));

	it('after closing returns the focus where it was', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('p') + 'panel', 'file results');
			await app.press(KEY.escape, closed(app));
			await app.press('Z', /1 {2}Zlista/);
			await app.press(KEY.f6 + KEY.f1, 'Add Line Comment');
			await app.press(KEY.escape, closed(app));
			await app.press(KEY.up + KEY.up + KEY.enter, /1 {2}Zlista/, 'the arrows work in the Explorer');
			assert.match(app.status, /Ln 1, Col 2/, 'the cursor in the file did not move');
		}));

	it('fits in the smallest window and reacts to resizing', () =>
		withApp(project, async app => {
			await app.press(KEY.f1, 'File: Save');
			app.resize(30, 8);
			await app.until(
				() => app.screen.length === 8 && isOpen(app) && app.screen[0]!.includes('┐') && app.screen.some(line => line.includes('┘')),
			);
			app.resize(80, 24);
			await app.until(() => app.screen.length === 24 && app.screen.some(line => line.includes('File: Save All')));
		}));
});
