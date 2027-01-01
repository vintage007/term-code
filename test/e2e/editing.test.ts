import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { KEY, withApp } from './harness.js';

const CODE = 'export function suma(a: number, b: number) {\n\treturn a + b;\n}\n';
const lines = (count: number): string => Array.from({ length: count }, (_, i) => `wiersz ${i + 1}`).join('\n');
const read = (file: string): string => fs.readFileSync(file, 'utf8');

describe('editing', { concurrency: 4 }, () => {
	it('opens a folder, edits a file and saves it', () =>
		withApp({ 'src/app.ts': CODE, 'README.md': '# Projekt\n' }, async (app, { file }) => {
			await app.until('README.md');
			assert.ok(
				app.screen.findIndex(line => line.includes('src')) < app.screen.findIndex(line => line.includes('README.md')),
				'folders come before files',
			);
			await app.press(KEY.enter + KEY.down + KEY.enter, 'Ln 1, Col 1');
			assert.match(app.tabs, /app\.ts ×/);
			assert.match(app.status, /Tab Size: 4 {2}UTF-8 {2}LF {2}TypeScript/);
			await app.press('let x;\r', /app\.ts ●/);
			await app.press(KEY.ctrl('s'), /app\.ts ×/);
			assert.equal(read(file('src/app.ts')), `let x;\n${CODE}`);
		}));

	it('highlights the syntax and shows the cursor where typing happens', () =>
		withApp(
			{ 'a.ts': CODE },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.until(() => app.color(7, 3).fg !== app.color(14, 3).fg, 'different colors for keywords and names');
				await app.press(KEY.down + KEY.end, 'Ln 2, Col 15');
				assert.deepEqual(app.cursor, { x: 4 + 7 + 4 + 'return a + b;'.length, y: 4 });
			},
			{ target: 'a.ts' },
		));

	it('editor commands work as in VS Code', () =>
		withApp(
			{ 'a.ts': 'const a = 1;\nconst b = 2;\n' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('\x1f', '// const a = 1;', 'Ctrl+/ comments a line');
				await app.press(KEY.ctrl('z'), /1 {2}const a = 1;/, 'Ctrl+Z undoes');
				await app.press('\x1b[1;5C', 'Col 6', 'Ctrl+arrow moves by a word');
				await app.press(KEY.ctrlHome + '\x1b[1;3B', /1 {2}const b = 2;/, 'Alt+arrow moves the line');
				await app.press(KEY.ctrl('a'), '(26 selected)', 'Ctrl+A selects everything');
				await app.press('if (x) {', '{}', 'the bracket closes by itself');
				await app.press(KEY.enter, 'Ln 2, Col 5', 'Enter inside brackets adds indentation');
				await app.press(KEY.ctrl('s'), /a\.ts ×/);
				assert.equal(read(file('a.ts')), 'if (x) {\n    \n}');
			},
			{ target: 'a.ts' },
		));

	it('Ctrl+D deletes a line in a file and changes nothing in the find field', () =>
		withApp(
			{ 'a.txt': 'raz\ndwa\ntrzy\ncztery\n' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down + KEY.ctrl('d'), /2 {2}trzy/, 'the line with the cursor');
				await app.press(KEY.shiftDown + KEY.shiftRight + KEY.ctrl('d'), /1 {2}raz/, 'all selected lines');
				await app.until(() => !app.screen.join('').includes('trzy') && !app.screen.join('').includes('cztery'));
				await app.press(KEY.ctrl('z'), /3 {2}cztery/, 'Ctrl+Z undoes');
				await app.press(KEY.ctrl('f') + 'raz' + KEY.ctrl('d'), '1 of 1');
				await app.press(KEY.escape, () => !app.screen.join('').includes(' of 1'));
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), 'raz\ntrzy\ncztery\n');
			},
			{ target: 'a.txt' },
		));

	it('a file opened again starts with an empty undo history', () =>
		withApp({ 'a.txt': 'raz\n', 'b.txt': 'dwa\n' }, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, /1 {2}raz/);
			await app.press('X', () => app.tabs.includes('●'), 'changed file');
			// The program learns about the save a moment after the file is on the disk, and until then closing would ask about the changes.
			await app.press(KEY.ctrl('s'), () => !app.tabs.includes('●'), 'saved file');
			assert.equal(read(file('a.txt')), 'Xraz\n');
			await app.press(KEY.ctrl('w'), 'Show All Commands');
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, /1 {2}Xraz/);
			await app.press(KEY.ctrl('z') + 'Y', /1 {2}YXraz/, 'there is nothing to undo, and the program keeps working');
			await app.press(KEY.ctrl('z'), /1 {2}Xraz/);
		}));

	it('undo restores the selection and cursors from before the change, and redo those from after it', () =>
		withApp(
			{ 'a.txt': 'raz dwa\nraz dwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight.repeat(3) + 'X', /1 {2}X dwa/);
				await app.press(KEY.ctrl('z'), 'Ln 1, Col 4 (3 selected)');
				await app.press(KEY.ctrl('y'), /1 {2}X dwa/);
				await app.until(/Ln 1, Col 2 +(?!\()/);
				await app.press(KEY.ctrl('z') + 'Y', /1 {2}Y dwa/, 'typing replaces the selection again');
				await app.press(KEY.ctrlHome + '\x1b[1;4B' + '-', /2 {2}-raz dwa/, 'Shift+Alt+↓ adds a cursor');
				await app.press(KEY.ctrlEnd, 'Ln 2, Col 9');
				await app.press(KEY.ctrl('z'), '2 selections');
			},
			{ target: 'a.txt' },
		));

	it('undo shows the place of the change, also far off the screen', () =>
		withApp(
			{ 'a.txt': lines(200) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press('X', /1 {2}Xwiersz 1 /);
				await app.press(KEY.ctrlEnd, /200 {2}wiersz 200/);
				await app.press(KEY.ctrl('z'), / 1 {2}wiersz 1 /);
				await app.until('Ln 1, Col 1');
			},
			{ target: 'a.txt' },
		));

	it('copies, cuts and pastes', () =>
		withApp(
			{ 'a.txt': 'raz dwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight.repeat(3), '(3 selected)');
				await app.press(KEY.ctrl('c') + KEY.end + KEY.ctrl('v'), 'raz dwaraz');
				await app.press(KEY.ctrlHome + KEY.shiftRight.repeat(4) + KEY.ctrl('x'), /1 {2}dwaraz/);
				await app.press(KEY.paste('jeden\rdwa'), /2 {2}dwadwaraz/, 'pasting many lines');
			},
			{ target: 'a.txt' },
		));

	it('Ctrl+Shift+] and Ctrl+Shift+[ scroll by a page', () =>
		withApp(
			{ 'a.txt': lines(200) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.pageDown, () => Number(/Ln (\d+)/.exec(app.status)?.[1]) > 20);
				await app.press(KEY.pageUp, 'Ln 1, Col 1');
				await app.press('\x1b[27;6;125~', () => Number(/Ln (\d+)/.exec(app.status)?.[1]) > 20, 'the same shortcut in tmux and xterm');
				await app.press('\x1b[27;6;123~', 'Ln 1, Col 1');
			},
			{ target: 'a.txt' },
		));

	it('turns on extended keys only in a terminal that knows them, and turns them off', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.until(() => app.output.includes('\x1b[>1u'), 'turning on the kitty protocol');
				assert.ok(!app.output.includes('\x1b[>4;2m'));
				app.send(KEY.ctrl('q'));
				await app.exited();
				assert.ok(app.output.includes('\x1b[<u'));
			},
			{ target: 'a.txt', knowsKittyKeys: true },
		));

	it('a long burst of keys loses nothing and adds nothing', () =>
		withApp(
			{ 'a.txt': lines(900) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down.repeat(700), 'Ln 701, Col 1');
				assert.match(app.tabs, /a\.txt ×/);
			},
			{ target: 'a.txt' },
		));

	it('scrolls horizontally to the cursor and back', () =>
		withApp(
			{ 'a.txt': `${'x'.repeat(300)}KONIEC\n` },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.end, 'KONIEC');
				assert.ok(app.cursor.x < 100);
				await app.press(KEY.home, () => !app.screen.join('').includes('KONIEC'));
			},
			{ target: 'a.txt' },
		));

	it('VS Code messages with file content do not reach the terminal', () =>
		withApp(
			// Highlighting such a long run of brackets exceeds the time limit, and VS Code then prints the start of the line.
			{ 'a.md': `\x1b]52;c;c2VrcmV0\x07${'['.repeat(18_000)}\n# naglowek\nzwykly\n` },
			async app => {
				await app.until('zwykly');
				const colorOf = (text: string): number => {
					const y = app.screen.findIndex(line => line.includes(text));
					return app.color(app.screen[y]!.indexOf(text), y).fg;
				};
				// Lines are highlighted one after another, so the color of the header appears only after the message about the first line.
				await app.until(() => colorOf('naglowek') !== colorOf('zwykly'), 'highlighted header');
				assert.ok(!app.output.includes('\x1b]52'), 'sequence from the file');
				assert.ok(!app.output.includes('Time limit'), 'VS Code message');
			},
			// A wrapped first line would take up the whole screen.
			{ target: 'a.md', settings: { '[markdown]': { 'editor.wordWrap': 'off' } } },
		));

	it('keeps the BOM and CRLF line endings', () =>
		withApp(
			{ 'a.txt': '\ufeffraz\r\ndwa\r\n' },
			async (app, { file }) => {
				await app.until('CRLF');
				await app.press(`X${KEY.enter}`, 'Ln 2, Col 1');
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), '\ufeffX\r\nraz\r\ndwa\r\n');
			},
			{ target: 'a.txt' },
		));

	it('creates a file that did not exist', () =>
		withApp(
			{},
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('nowy', /●/);
				await app.press(KEY.ctrl('s'), /×/);
				assert.equal(read(file('katalog/nowy.txt')), 'nowy');
			},
			{ target: 'katalog/nowy.txt' },
		));

	for (const [name, content, message] of [
		['binary', Buffer.from([1, 0, 2]), 'The file is binary'],
		['in another encoding', Buffer.from([0x7a, 0xb3, 0x6f]), 'is not encoded in'],
	] as const) {
		it(`does not open a file that is ${name}`, () =>
			withApp(
				{ 'x.dat': content },
				async (app, { file }) => {
					await app.until(message);
					assert.deepEqual(fs.readFileSync(file('x.dat')), content);
				},
				{ target: 'x.dat' },
			));
	}
});
