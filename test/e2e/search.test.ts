import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { createSlowFolder } from '../slowFolder.js';
import { KEY, withApp, type App } from './harness.js';

const project = {
	'a.txt': 'Kot i kot\nkotek\n',
	'src/b.ts': 'const x = 1;\nconst kot = x;\n',
	'src/ui/c.ts': '// kot\n',
	'wynik.log': 'kot\n',
	'.gitignore': '*.log\n',
};
const ALL = '5 results in 3 files';
const read = (file: string): string => fs.readFileSync(file, 'utf8');
/** The content of the side bar without the activity bar and the edge. */
const sideBar = (app: App): string[] => app.screen.slice(1).map(line => line.slice(4).replace(/ *│.*$/, ''));
/** The lines of the list of results, without the counter at the end. */
const results = (app: App): string[] => {
	const lines = sideBar(app),
		first = lines.findIndex(line => /^ [⌄›] /.test(line));
	return first < 0 ? [] : lines.slice(first, lines.indexOf('', first)).map(line => line.trim().replace(/ {2,}/, ' '));
};
/** A message wraps in a narrow bar, so we look for it in the joined text. */
const says = (app: App, text: string) => (): boolean => sideBar(app).join('').replace(/\s+/g, ' ').includes(text);
/** The list of results changes together with the editor content, and saving takes longer: until it ends the tab has the sign `●`. */
const isSaved = (app: App, content: RegExp) => (): boolean => content.test(app.screen.join('\n')) && app.tabs.includes('a.txt ×');
const without = (app: App, text: string) => (): boolean => !app.screen.join('\n').includes(text);

describe('project search', { concurrency: 4 }, () => {
	it('searches while typing and shows matches by file', () =>
		withApp(project, async app => {
			await app.until('a.txt');
			await app.press(KEY.findInFiles + 'kot', ALL);
			assert.deepEqual(results(app), [
				'⌄ a.txt 3',
				'Kot i kot',
				'Kot i kot',
				'kotek',
				'⌄ b.ts src 1',
				'const kot = x;',
				'⌄ c.ts src/ui 1',
				'// kot',
			]);
			await app.press('ek', '1 result in 1 file');
			await app.press('x', 'No results found.');
			await app.press(KEY.ctrl('a') + KEY.backspace, without(app, 'No results'), 'an empty field clears the results');
		}));

	it('opens a match without waiting between keys', () =>
		withApp(project, async app => {
			await app.until('a.txt');
			// The lines: a.txt, two matches "Kot i kot", "kotek".
			await app.press(KEY.findInFiles + 'kot' + KEY.down.repeat(4) + KEY.enter + 'X', /2 {2}Xek/);
			assert.match(app.status, /Ln 2, Col 2/);
		}));

	it('the space bar shows a match and collapses a file, and the focus stays on the list', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.down + KEY.down + ' ', 'Ln 1, Col 4 (3 selected)');
			await app.press(KEY.down + ' ', 'Ln 1, Col 10 (3 selected)', 'the next key still moves the list');
			const [current, other] = [app.color(48, 3).bg, app.color(42, 3).bg];
			assert.notEqual(current, app.color(46, 3).bg, 'the current match is highlighted in the file');
			assert.notEqual(other, app.color(46, 3).bg, 'the others too');
			await app.press(KEY.left + ' ', () => results(app)[1]?.includes('b.ts') ?? false, 'the file collapses');
			await app.press(KEY.right, () => results(app)[1] === 'Kot i kot', 'an arrow expands');
			await app.press(KEY.f6 + 'Y', 'Kot i Y', 'F6 goes back to the editor');
		}));

	it('F4 and Shift+F4 open successive matches', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.f4, 'Ln 1, Col 4 (3 selected)');
			await app.press(KEY.f4 + KEY.f4, 'Ln 2, Col 4 (3 selected)');
			await app.press(KEY.f4, /b\.ts ×/);
			await app.press(KEY.shiftF4.repeat(4), /▎c\.ts ×/, 'before the first one comes the last');
		}));

	it('options are turned on by a shortcut or by Tab and the space bar, and an invalid expression is reported', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.alt('c'), '4 results in 3 files');
			await app.press(KEY.alt('w'), '3 results in 3 files');
			await app.press(KEY.tab + ' ', '4 results in 3 files', 'the first Tab leads to matching case');
			await app.press(KEY.tab + KEY.enter, ALL);
			await app.press(KEY.tab + ' ' + KEY.shiftTab.repeat(3) + 'k(', 'Invalid regular expression');
			await app.press(KEY.backspace + '.t$', '2 results in 2 files');
		}));

	it('limits files with patterns and can search ignored ones', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.queryDetails + '*.ts', '2 results in 2 files');
			await app.press(KEY.down + 'ui', '1 result in 1 file');
			await app.press(KEY.up + KEY.ctrl('a') + '../nie-ma', 'Search path not found');
			await app.press(KEY.ctrl('a') + '*.py', says(app, "No results found in '*.py' excluding 'ui'"), 'no results');
			await app.press(KEY.ctrl('a') + KEY.backspace + KEY.down + KEY.ctrl('a') + KEY.backspace, ALL);
			await app.press(KEY.tab + ' ', '6 results in 4 files', 'file from .gitignore');
		}));

	it('searches unsaved changes and refreshes the results while editing', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('kot ', /●/);
			await app.press(KEY.findInFiles + 'kot', '6 results in 3 files');
			await app.press(KEY.f6 + KEY.ctrl('z').repeat(2) + KEY.ctrlEnd + 'kot kot kot', '8 results in 3 files');
			assert.equal(read(file('a.txt')), project['a.txt']);
		}));

	it('starts with the selection in the editor', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'b.ts' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.shiftRight.repeat(5) + KEY.findInFiles, '2 results in 1 file');
			assert.match(sideBar(app)[1]!, /const +Aa/);
		}));

	it('searches the folder chosen in the Explorer', () =>
		withApp(project, async app => {
			await app.press(' ', 'b.ts');
			await app.press(KEY.alt('F'), './src');
			await app.press('kot', '2 results in 2 files');
		}));

	it('without a folder searches open files', () =>
		withApp(
			project,
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f1 + 'find in files' + KEY.enter, 'SEARCH');
				await app.press('kot', '3 results in 1 file');
				await app.until(says(app, 'Only open files are currently searched.'), 'explanation');
				await app.press(KEY.ctrl('b') + 'Z', /1 {2}ZKot/);
			},
			{ target: 'a.txt' },
		));

	it('shows control characters from a name and content instead of executing them', () =>
		withApp({ 'zly\x1b[2J.txt': 'kot \x1b[31mczerwony\x07 \u202eodwrotny\n' }, async app => {
			await app.press(KEY.findInFiles + 'kot', '1 result in 1 file');
			assert.deepEqual(results(app), ['⌄ zly␛[2J.txt 1', 'kot ␛[31mczerwony␇ �odwro']);
		}));

	it('stops a long search on Escape', () =>
		withApp({ 'a.txt': 'kot\n' }, async (app, { file }) => {
			await app.until('a.txt');
			createSlowFolder(file('wolne'));
			await app.press(KEY.findInFiles + 'nie ma', 'Searching...');
			await app.press(KEY.escape, 'Search was canceled');
			fs.rmSync(file('wolne'), { recursive: true });
			await app.press(KEY.ctrl('a') + 'kot', '1 result in 1 file', 'the next search works');
		}));

	it('works with the Explorer and a small window', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.showExplorer, 'EXPLORER');
			await app.press(KEY.showExplorer + KEY.f6 + KEY.ctrl('b'), 'Show All Commands');
			await app.press(KEY.ctrl('b'), 'EXPLORER');
			await app.press(KEY.findInFiles, ALL, 'the results were waiting');
			app.resize(30, 8);
			await app.until(() => app.screen.length === 8 && app.tabs.includes('SEARCH'));
			app.resize(200, 24);
			await app.until(() => app.tabs.indexOf('│') > 40, 'a wide terminal has a wider bar');
		}));
});

describe('replacing in the project', { concurrency: 4 }, () => {
	it('replaces everything after confirmation and leaves the rest of the files unchanged', () =>
		withApp({ ...project, 'crlf.txt': '\ufeffkot\r\nżółw kot\n\rkot' }, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', '8 results in 4 files');
			await app.until('// kotlis', 'the list shows the text before and after the replacement');
			await app.press(KEY.ctrlAltEnter, "Replace 8 occurrences across 4 files with 'lis'?");
			await app.press(KEY.escape, without(app, 'Replace 8'), 'Escape cancels');
			assert.equal(read(file('a.txt')), project['a.txt']);
			await app.press(KEY.tab.repeat(2) + KEY.enter, '[Replace]', 'All button');
			await app.press(KEY.enter, says(app, "Replaced 8 occurrences across 4 files with 'lis'."), 'summary');
			assert.equal(read(file('a.txt')), 'lis i lis\nlisek\n');
			assert.equal(read(file('src/b.ts')), 'const x = 1;\nconst lis = x;\n');
			assert.equal(read(file('crlf.txt')), '\ufefflis\r\nżółw lis\n\rlis');
			assert.equal(read(file('wynik.log')), 'kot\n');
		}));

	it('says that after the replacement there may still be matches beyond the limit', () =>
		withApp({ 'a.txt': 'kot\n'.repeat(20_001) }, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', '20000 results in 1 file');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, says(app, 'there may be more matches'), 'warning');
			assert.equal(read(file('a.txt')), `${'lis\n'.repeat(20_000)}kot\n`);
		}));

	it('replaces a single match and a file, and the change can be undone', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis' + KEY.up, ALL);
			await app.press(KEY.down.repeat(3), () => results(app).length > 0);
			await app.press(KEY.replaceResult, '4 results in 3 files');
			await app.until(isSaved(app, /1 {2}lis i kot/), 'saved replacement of a match');
			assert.equal(read(file('a.txt')), 'lis i kot\nkotek\n');
			await app.press(KEY.left + KEY.f1 + 'search replace' + KEY.enter, '2 results in 2 files', 'from the palette when a file is selected');
			await app.until(isSaved(app, /2 {2}lisek/), 'saved replacement in a file');
			assert.equal(read(file('a.txt')), 'lis i lis\nlisek\n');
			await app.press(KEY.f6 + KEY.ctrl('p') + 'a.txt' + KEY.enter + KEY.ctrl('z'), /2 {2}kotek/);
		}));

	it('uses expression groups and preserves case', () =>
		withApp({ 'a.txt': 'kot=1\nKOT=22\n' }, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + '(kot)=(\\d+)' + KEY.alt('r'), '2 results in 1 file');
			await app.press(KEY.down + '$2:$1', '1:kot');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Replaced 2');
			assert.equal(read(file('a.txt')), '1:kot\n22:KOT\n');
			await app.press(KEY.replaceInFiles + KEY.alt('r') + KEY.ctrl('a') + 'kot', '2 results in 1 file');
			await app.press(KEY.down + KEY.ctrl('a') + 'lis' + KEY.alt('p') + KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Replaced 2');
			assert.equal(read(file('a.txt')), '1:lis\n22:LIS\n');
		}));

	it('does not touch places that someone changed after the search, and says so', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', ALL);
			fs.writeFileSync(file('a.txt'), 'inny tekst\nkotek\n');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, '2 occurrences not replaced');
			assert.equal(read(file('a.txt')), 'inny tekst\nlisek\n');
			assert.equal(read(file('src/ui/c.ts')), '// lis\n');
		}));

	it('reports a file that must not be written and changes the others', { skip: process.getuid?.() === 0 }, () =>
		withApp(project, async (app, { file }) => {
			fs.chmodSync(file('a.txt'), 0o444);
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', ALL);
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Failed to replace in 1 of 3 files');
			assert.equal(read(file('a.txt')), project['a.txt']);
			assert.equal(read(file('src/ui/c.ts')), '// lis\n');
		}),
	);

	it('Delete removes a match from the list, so replacing skips it', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis' + KEY.up, ALL);
			await app.press(KEY.down.repeat(3) + KEY.delete, '4 results in 3 files');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Replaced 4');
			assert.equal(read(file('a.txt')), 'Kot i lis\nlisek\n');
		}));
});
