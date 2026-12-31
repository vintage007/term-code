import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { App, createFixture, KEY, withApp, type Fixture } from './harness.js';

const NEW_FILE = KEY.ctrl('k') + 'n',
	NEW_FOLDER = KEY.ctrl('k') + 'N',
	OPEN_FOLDER = KEY.ctrl('k') + KEY.ctrl('o'),
	CLOSE_FOLDER = KEY.ctrl('k') + 'f';
const project = { 'src/a.ts': 'const a = 1;\n', 'src/b.ts': 'const b = 2;\n', 'plik.txt': 'raz\n' };

const text = (app: App): string => app.screen.join('\n');
const has =
	(app: App, ...parts: string[]) =>
	(): boolean =>
		parts.every(part => text(app).includes(part));
const hasNot = (app: App, part: string) => (): boolean => !text(app).includes(part);
const read = (file: string): string => fs.readFileSync(file, 'utf8');
/** A folder next to the open project. */
const addSibling = ({ root }: Fixture, name: string, files: Record<string, string>): string => {
	const folder = path.join(root, name);
	fs.mkdirSync(folder);
	for (const [file, content] of Object.entries(files)) {
		fs.writeFileSync(path.join(folder, file), content);
	}
	return folder;
};

describe('File menu', { concurrency: 4 }, () => {
	it('opens from the keyboard, shows shortcuts and fits in 80×24', () =>
		withApp(
			project,
			async app => {
				await app.until('plik.txt');
				await app.press(KEY.f10, 'New Text File');
				for (const line of [
					/Open\.\.\. +Ctrl\+O/,
					/Open Folder\.\.\. +Ctrl\+K Ctrl\+O/,
					/New File\.\.\. +Ctrl\+K N /,
					/Rename\.\.\. +F2/,
					/Exit +Ctrl\+Q/,
				]) {
					assert.match(text(app), line);
				}
				await app.press(KEY.escape, hasNot(app, 'New Text File'), 'Escape closes');
				await app.press(KEY.alt('f'), 'New Text File', 'Alt+F');
				await app.press(KEY.f10, hasNot(app, 'New Text File'), 'F10 a second time closes');
				await app.press(KEY.f1 + 'application menu' + KEY.enter, 'New Text File', 'from the palette');
			},
			{ cols: 80, rows: 24 },
		));

	it('a letter chooses an item, and the following keys already go to the file', () =>
		withApp(project, async app => {
			await app.until('plik.txt');
			await app.press(KEY.f10 + 'nnotatka', /1 {2}notatka/);
			assert.match(app.tabs, /Untitled-1 ●/);
			assert.match(app.screen[0]!, /^ File {2}Edit {2}Selection +Untitled-1 - projekt - term-code/);
		}));

	it('works in the smallest window', () =>
		withApp(
			project,
			async app => {
				await app.until('EXPLORER');
				await app.press(KEY.f10 + KEY.up, 'Exit');
				app.send(KEY.enter);
				await app.exited();
				assert.equal(app.exitCode, 0);
			},
			{ cols: 40, rows: 8 },
		));
});

describe('files in the Explorer', { concurrency: 4 }, () => {
	it('creates a file in the selected folder, ready for typing right away', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(NEW_FILE + 'nowy.ts' + KEY.enter + 'let x;', /1 {2}let x;/);
			assert.match(app.tabs, /nowy\.ts ●/);
			await app.press(KEY.ctrl('s'), /nowy\.ts ×/);
			assert.equal(read(file('src/nowy.ts')), 'let x;');
			await app.until(/ nowy\.ts +│/, 'it is visible in the tree');
		}));

	it('creates a file next to the open one, also when the focus is in the editor', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press(NEW_FILE + 'c.ts' + KEY.enter, /c\.ts ×/);
			assert.ok(fs.existsSync(file('src/c.ts')), 'file in the same folder');
		}));

	it('the up arrow selects the whole folder, so a new one is created in it', () =>
		withApp({ 'src/a.ts': '' }, async (app, { file }) => {
			await app.until('src');
			await app.press(KEY.up + NEW_FOLDER + 'docs/plan' + KEY.enter, () => app.screen.some(line => / plan +│/.test(line)));
			assert.ok(fs.statSync(file('docs/plan')).isDirectory());
			await app.press(NEW_FILE + 'a/b.md' + KEY.enter, /b\.md ×/, 'a file together with a folder');
			assert.equal(read(file('docs/plan/a/b.md')), '');
		}));

	it('explains why a name is wrong and creates nothing', () =>
		withApp(project, async (app, { file, root }) => {
			await app.until('plik.txt');
			await app.press(KEY.up + NEW_FILE + 'plik.txt', 'already exists');
			await app.press(KEY.ctrl('a') + '../obok.txt' + KEY.enter, 'not valid as', 'Enter does not confirm');
			await app.press(KEY.ctrl('a') + KEY.backspace + KEY.enter, 'be provided');
			await app.press(KEY.escape, hasNot(app, 'be provided'));
			assert.deepEqual(fs.readdirSync(file('.')).sort(), ['plik.txt', 'src']);
			assert.ok(!fs.existsSync(path.join(root, 'obok.txt')));
			await app.press(KEY.down + KEY.down + KEY.enter, /1 {2}raz/, 'the list works again');
		}));

	it('renames an open file and keeps the unsaved changes', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('XY', /1 {2}XYraz/);
			await app.press(KEY.showExplorer + KEY.f2 + 'nowa' + KEY.enter, /nowa\.txt ●/, 'the name without the extension is selected');
			assert.ok(!fs.existsSync(file('plik.txt')));
			assert.equal(read(file('nowa.txt')), 'raz\n');
			await app.press(KEY.ctrl('s'), /nowa\.txt ×/);
			assert.equal(read(file('nowa.txt')), 'XYraz\n');
			assert.ok(!fs.existsSync(file('plik.txt')), 'saving does not bring back the old name');
			await app.press(KEY.showExplorer + 'Z', /1 {2}XYZraz/, 'the cursor stayed in place');
		}));

	it("does not overwrite someone else's changes after a rename", () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X', /●/);
			fs.writeFileSync(file('plik.txt'), 'cudze');
			fs.utimesSync(file('plik.txt'), new Date(), new Date(Date.now() + 5000));
			await app.press(KEY.showExplorer + KEY.f2 + 'nowa' + KEY.enter, /nowa\.txt ●/);
			await app.press(KEY.ctrl('s'), '[Overwrite]');
			assert.equal(read(file('nowa.txt')), 'cudze');
		}));

	it('renaming a folder moves the files opened from it', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press('X' + KEY.ctrl('p') + 'b.ts' + KEY.enter, /const b/);
			await app.press(KEY.showExplorer + KEY.left + KEY.f2 + 'lib' + KEY.enter, /lib › b\.ts/);
			await app.press(KEY.ctrl('k') + 's', /a\.ts × .b\.ts ×/);
			assert.equal(read(file('lib/a.ts')), 'Xconst a = 1;\n');
			assert.ok(!fs.existsSync(file('src')));
		}));

	it('deletes after confirmation and closes the tab', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.showExplorer + KEY.backspace, has(app, "permanently delete 'plik.txt'?", '[Delete]', 'irreversible'));
			await app.press(KEY.escape, hasNot(app, 'irreversible'));
			assert.ok(fs.existsSync(file('plik.txt')), 'Escape cancels');
			await app.press(KEY.delete, '[Delete]');
			await app.press(KEY.enter, hasNot(app, 'plik.txt'));
			assert.ok(!fs.existsSync(file('plik.txt')));
			await app.press(KEY.backspace, "permanently delete 'src' and its", 'the next one is selected');
		}));

	it('warns before unsaved changes in a folder are lost', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press('X', /●/);
			await app.press(KEY.showExplorer + KEY.left + KEY.delete, 'with unsaved changes in 1');
			await app.press(KEY.enter, () => !app.tabs.includes('a.ts'), 'the tab disappears without a second question');
			assert.ok(!fs.existsSync(file('src')));
		}));

	it('from the menu deletes the active file, not the one selected earlier in the Explorer', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.showExplorer + KEY.up + KEY.showExplorer + KEY.f10 + 'd', "permanently delete 'plik.txt'?");
			await app.press(KEY.enter, hasNot(app, 'plik.txt'));
			assert.ok(fs.existsSync(file('src/a.ts')));
		}));

	it('says why it did not create, rename or delete a file', { skip: process.getuid?.() === 0 }, () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			fs.chmodSync(file('.'), 0o500);
			try {
				await app.press(KEY.down + NEW_FILE + 'x' + KEY.enter, "Unable to create 'x'");
				await app.press(KEY.escape, hasNot(app, 'Unable to'));
				await app.press(KEY.f2 + 'y' + KEY.enter, "Unable to rename 'plik.txt'");
				await app.press(KEY.escape, hasNot(app, 'Unable to'));
				await app.press(KEY.delete, '[Delete]');
				await app.press(KEY.enter, "Unable to delete 'plik.txt'");
				await app.until(/ plik\.txt +│/, 'stays on the list');
			} finally {
				fs.chmodSync(file('.'), 0o700);
			}
		}),
	);

	it('shows control characters in a name instead of executing them', () =>
		withApp({ 'zly\x1b[2J.txt': 'raz' }, async (app, { file }) => {
			await app.until('zly␛[2J.txt');
			await app.press(KEY.f2 + KEY.home + 'X', /Xzly␛\[2J\.txt/);
			await app.press(KEY.escape, hasNot(app, 'Xzly'));
			await app.press(KEY.delete, "delete 'zly␛[2J.txt'?");
			await app.press(KEY.enter, hasNot(app, 'zly'));
			assert.deepEqual(fs.readdirSync(file('.')), []);
		}));
});

describe('opening and saving under a name', { concurrency: 4 }, () => {
	for (const [name, keys, title] of [
		['Ctrl+O', KEY.ctrl('o'), 'Open File or Folder'],
		['Ctrl+K Ctrl+O', OPEN_FOLDER, 'Open Folder'],
	] as const) {
		it(`${name} opens another folder in place of the current one`, () =>
			withApp(project, async (app, fixture) => {
				addSibling(fixture, 'drugi', { 'inny.txt': 'z drugiego' });
				await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
				await app.press(keys, has(app, title, 'projekt', 'drugi'), 'the list starts with neighboring folders');
				await app.press('drugi' + KEY.enter, /drugi\/ +│/);
				await app.press(KEY.enter, /DRUGI/, 'folder name in the Explorer');
				assert.doesNotMatch(app.tabs, /plik\.txt/, 'the tabs of the previous one disappear');
				await app.press(KEY.ctrl('p') + 'txt', 'inny.txt  ');
				assert.doesNotMatch(text(app), /plik\.txt/, 'quick open knows only the new folder');
				await app.press(KEY.enter, /1 {2}z drugiego/);
			}));
	}

	it("before changing the folder asks about unsaved files, and it is possible to change one's mind", () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', { 'inny.txt': '' });
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X' + OPEN_FOLDER, 'Enter: Open');
			await app.press('drugi' + KEY.enter, /drugi\/ +│/);
			await app.press(KEY.enter, '[Save]');
			await app.press(KEY.escape, hasNot(app, '[Save]'));
			assert.match(app.tabs, /plik\.txt ●/, 'everything stays');
			assert.match(app.screen[2]!, /PROJEKT/);
		}));

	it('Ctrl+O opens the chosen file and keeps the folder; ~ leads to the home folder', () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', { 'inny.txt': 'z drugiego' });
			await app.until('plik.txt');
			await app.press(KEY.ctrl('o'), 'Enter: Open');
			await app.press('projekt' + KEY.enter, has(app, '│ ..', '│ src', '│ plik.txt'), 'folders and files');
			await app.press(KEY.ctrl('a') + '~', has(app, 'dane', 'drugi', 'projekt'), 'home folder');
			await app.press('dru' + KEY.enter, 'inny.txt');
			await app.press(KEY.down, 'Enter: Select');
			await app.press(KEY.down + KEY.up + KEY.down + KEY.enter + 'X', /1 {2}Xz drugiego/, 'typing is possible right away');
			assert.match(app.screen[2]!, /PROJEKT/);
		}));

	it('says that the path does not exist and offers to create the folder', () =>
		withApp(project, async (app, { root }) => {
			await app.until('plik.txt');
			await app.press(KEY.ctrl('o') + 'brak.txt' + KEY.enter, 'Please enter a path that exists.');
			await app.press(KEY.escape, hasNot(app, 'Enter: Open'));
			await app.press(OPEN_FOLDER + 'nowy' + KEY.enter, has(app, 'nowy does not exist', 'Escape: Cancel'));
			await app.press(KEY.enter, 'NOWY');
			assert.ok(fs.statSync(path.join(root, 'nowy')).isDirectory());
		}));

	it('a new untitled file gets its name when saved', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(KEY.ctrl('n') + 'treść' + KEY.ctrl('n') + 'drugi', /Untitled-1 ● .Untitled-2 ●/);
			await app.press(KEY.ctrl('s'), has(app, 'Save As', 'projekt/Untitled-2'));
			await app.press('notatki.md' + KEY.enter + '!', /notatki\.md ●/, 'the next key already goes to the file');
			assert.equal(read(file('notatki.md')), 'drugi');
			assert.match(app.status, /Markdown/);
			await app.press(KEY.ctrl('s'), /notatki\.md ×/);
			assert.equal(read(file('notatki.md')), 'drugi!');
		}));

	it('asks before overwriting an existing file', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press(KEY.saveAs, 'Save As');
			await app.press('b' + KEY.enter, 'b.ts already exists. Are you sure you want to overwrite it?', 'only the name is selected');
			await app.press(KEY.escape, 'Save As', 'Escape goes back to choosing the name');
			assert.equal(read(file('src/b.ts')), project['src/b.ts']);
			await app.press(KEY.enter, 'already exists');
			await app.press(KEY.enter, /b\.ts ×/);
			assert.equal(read(file('src/b.ts')), project['src/a.ts']);
			assert.equal(read(file('src/a.ts')), project['src/a.ts'], 'the original stays');
			assert.doesNotMatch(app.tabs, /a\.ts/);
		}));

	it('closes the folder', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(CLOSE_FOLDER, () => !app.tabs.includes('EXPLORER') && !app.tabs.includes('plik.txt'));
			await app.press(NEW_FOLDER, 'Open a folder first.');
			await app.press(KEY.escape, hasNot(app, 'Open a folder first.'));
			await app.press(NEW_FILE + 'x', /Untitled-1 ●/, 'New File creates an untitled file');
		}));

	it('on exit asks about an untitled file, and after a dropped connection keeps its content', async () => {
		const fixture = createFixture(project);
		const first = new App(fixture, '.');
		try {
			await first.until('plik.txt');
			await first.press(KEY.ctrl('n') + 'ważne' + KEY.ctrl('q'), 'Do you want to save the changes you made to Untitled-1?');
			await first.press(KEY.escape, hasNot(first, '[Save]'));
			first.kill('SIGHUP');
			await first.exited();
			const second = new App(fixture, '.');
			await second.until('Unsaved content of');
			assert.match(text(second), /Untitled-1/);
			const shown = path.join(fixture.data, 'recovery/shown');
			assert.equal(read(path.join(shown, fs.readdirSync(shown)[0]!, 'content')), 'ważne');
			second.send(KEY.ctrl('q'));
			await second.exited();
		} finally {
			fixture.remove();
		}
	});

	it('changing the folder does not end the terminal', () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', {});
			await app.until('plik.txt');
			await app.press(KEY.ctrlJ, /│\$/);
			await app.press('A=zyje' + KEY.enter + OPEN_FOLDER, 'Enter: Open', 'the shortcut works from the terminal too');
			await app.press('drugi' + KEY.enter, /drugi\/ +│/);
			await app.press(KEY.enter, 'DRUGI');
			await app.press(KEY.ctrlJ + 'echo $A-nadal' + KEY.enter, 'zyje-nadal');
		}));
});
