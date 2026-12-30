/** The "Selection" menu from the bar: items from VS Code, multiple cursors and two switches at the end. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copied, KEY, MOUSE, withApp, type App } from './harness.js';

const SELECTION = { x: 14, y: 0 };
/** An item that is not in other menus or anywhere else on the screen. */
const IN_MENU = 'Shrink Selection';
const PROMPT = /│\$ +$/;
/** `Escape` alone together with the next key would mean `Alt`. */
const ESCAPE = '\x1b[27u';
const text = (app: App): string => app.screen.join('\n');
const isClosed = (app: App) => (): boolean => !text(app).includes(IN_MENU);
/** The file content visible next to the line numbers. */
const content = (app: App): string[] => app.screen.flatMap(line => /^.{2,8}\d {2}(.*)$/.exec(line)?.[1]!.trimEnd() ?? []);
const shows =
	(app: App, ...lines: string[]) =>
	(): boolean =>
		isClosed(app)() && JSON.stringify(content(app)) === JSON.stringify(lines);

/** Chooses a menu item and waits until the menu disappears, because it covers the content. */
async function choose(app: App, item: string): Promise<void> {
	await app.press(MOUSE.click(SELECTION), IN_MENU);
	await app.press(MOUSE.click(app.find(` ${item} `, 1)), isClosed(app), `menu closed after "${item}"`);
}

describe('Selection menu', { concurrency: 4 }, () => {
	it('opens from the keyboard, has the items and shortcuts from VS Code and fits in 80×24', () =>
		withApp(
			{ 'a.ts': 'raz\n' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f10 + KEY.right + KEY.right, IN_MENU);
				assert.match(app.screen[0]!, /^ File {2}Edit {2}Selection /);
				const start = app.screen.findIndex(line => line.includes('┌')),
					end = app.screen.findIndex(line => line.includes('└'));
				assert.deepEqual(
					app.screen.slice(start + 1, end).map(line => /[│├](.*)[│┤]/.exec(line)![1]!.trim().replace(/ {2,}/, ' | ').replace(/─+/, '-')),
					[
						'Select All | Ctrl+A',
						'Expand Selection | Shift+Alt+RightArrow',
						'Shrink Selection | Shift+Alt+LeftArrow',
						'-',
						'Copy Line Up | Ctrl+Shift+Alt+UpArrow',
						'Copy Line Down | Ctrl+Shift+Alt+DownArrow',
						'Move Line Up | Alt+UpArrow',
						'Move Line Down | Alt+DownArrow',
						'Duplicate Selection',
						'-',
						'Add Cursor Above | Shift+Alt+UpArrow',
						'Add Cursor Below | Shift+Alt+DownArrow',
						'Add Cursors to Line Ends | Shift+Alt+I',
						'Add Next Occurrence | Ctrl+K D',
						'Add Previous Occurrence',
						'Select All Occurrences | Ctrl+Shift+L',
						'-',
						'Switch to Ctrl+Click for Multi-Cursor',
						'Column Selection Mode',
					],
				);
				await app.press(KEY.escape, isClosed(app));
				await app.press(KEY.alt('s'), IN_MENU, 'Alt+S');
				await app.press(KEY.right, 'New Text File', 'from the last menu to the first');
			},
			{ target: 'a.ts', cols: 80, rows: 24 },
		));

	it('selects, copies and moves lines', () =>
		withApp(
			{ 'a.ts': 'f(raz, [dwa]);\nx' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(MOUSE.click(app.find('dwa', 1)), 'Ln 1, Col 10');
				await choose(app, 'Expand Selection');
				await app.until('(3 selected)');
				await choose(app, 'Expand Selection');
				await app.until('(5 selected)', 'together with the bracket');
				await choose(app, 'Shrink Selection');
				await app.until('(3 selected)');
				await choose(app, 'Duplicate Selection');
				await app.until(shows(app, 'f(raz, [dwadwa]);', 'x'));
				await choose(app, 'Copy Line Down');
				await app.until(shows(app, 'f(raz, [dwadwa]);', 'f(raz, [dwadwa]);', 'x'));
				await app.press(KEY.ctrlEnd, 'Ln 3, Col 2');
				await choose(app, 'Move Line Up');
				await app.until(shows(app, 'f(raz, [dwadwa]);', 'x', 'f(raz, [dwadwa]);'));
				await choose(app, 'Move Line Down');
				await choose(app, 'Copy Line Up');
				await app.until(shows(app, 'f(raz, [dwadwa]);', 'f(raz, [dwadwa]);', 'x', 'x'));
				await choose(app, 'Select All');
				await app.until('(39 selected)');
				await app.press('nic', shows(app, 'nic'));
			},
			{ target: 'a.ts' },
		));

	it('adds cursors above and below the current one and at line ends', () =>
		withApp(
			{ 'a.ts': 'raz\ndwa\ntrzy' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down, 'Ln 2, Col 1');
				await choose(app, 'Add Cursor Above');
				await app.until('2 selections');
				await choose(app, 'Add Cursor Below');
				await app.until('3 selections');
				await app.press('-', shows(app, '-raz', '-dwa', '-trzy'));
				await app.press(ESCAPE + KEY.ctrl('a'), '(15 selected)');
				await choose(app, 'Add Cursors to Line Ends');
				await app.until('3 selections');
				await app.press(';', shows(app, '-raz;', '-dwa;', '-trzy;'));
			},
			{ target: 'a.ts' },
		));

	it('selects successive occurrences of a word, and find keeps its options', () =>
		withApp(
			{ 'a.ts': 'a ab a\nA\na' },
			async app => {
				await app.until('Ln 1, Col 1');
				await choose(app, 'Add Next Occurrence');
				await app.until('(1 selected)');
				await choose(app, 'Add Next Occurrence');
				await app.until('2 selections');
				assert.match(app.status, /Find options: Match Case, Match Whole Word/);
				await choose(app, 'Add Next Occurrence');
				await app.until('3 selections');
				await app.press('x', shows(app, 'x ab x', 'A', 'x'), 'only the whole word and the same letter case');
				await app.press(KEY.ctrl('z'), shows(app, 'a ab a', 'A', 'a'));
				await app.press(ESCAPE + KEY.ctrlHome, 'Ln 1, Col 1 ');
				await choose(app, 'Add Previous Occurrence');
				await app.until('(1 selected)');
				await choose(app, 'Add Previous Occurrence');
				await app.until('2 selections');
				await app.press('y', shows(app, 'y ab a', 'A', 'y'));
				await app.press(KEY.ctrl('z') + ESCAPE + KEY.ctrlHome, shows(app, 'a ab a', 'A', 'a'));
				await choose(app, 'Select All Occurrences');
				await app.until('3 selections');
				await app.press(MOUSE.rightClick(app.find('ab a', 3)), 'Change All Occurrences');
				await app.press(MOUSE.click(app.find('Change All Occurrences')), () => !text(app).includes('Change All'));
				await app.until('3 selections');
				await app.press(KEY.ctrl('f'), 'of 5', 'ordinary find requires neither whole words nor letter case');
			},
			{ target: 'a.ts' },
		));

	it('the shortcuts work in a classic terminal too, and Ctrl+D still deletes a line', () =>
		withApp(
			{ 'a.ts': '[raz]\nraz\ndwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.right + '\x1b[1;4C', '(3 selected)', 'Shift+Alt+→');
				await app.press('\x1b[1;4C', '(5 selected)');
				await app.press('\x1b[1;4D', '(3 selected)', 'Shift+Alt+←');
				await app.press(KEY.down + '\x1b[1;4A', '2 selections', 'Shift+Alt+↑');
				await app.press(ESCAPE + '\x1b[1;4B', '2 selections', 'Shift+Alt+↓');
				await app.press(ESCAPE + KEY.ctrl('a') + '\x1bI', '3 selections', 'Shift+Alt+I');
				await app.press(ESCAPE + KEY.ctrlHome + KEY.right + '\x1b[108;6u', '2 selections', 'Ctrl+Shift+L');
				await app.press('x', shows(app, '[x]', 'x', 'dwa'));
				await app.press(ESCAPE + KEY.ctrlHome + KEY.ctrl('d'), shows(app, 'x', 'dwa'));
				await app.press(KEY.down + '\x1b[1;4C' + 'y', shows(app, 'x', 'y'), 'typing waits for the selection');
			},
			{ target: 'a.ts' },
		));

	it('Ctrl+K D selects the next occurrence, also from the find field', () =>
		withApp(
			{ 'a.ts': 'raz dwa\nraz\nraz' },
			async app => {
				const next = `${KEY.ctrl('k')}d`;
				await app.until('Ln 1, Col 1');
				await app.press(next, '(3 selected)', 'the word under the cursor');
				await app.press(next, '2 selections');
				await app.press(next + 'x', shows(app, 'x dwa', 'x', 'x'));
				await app.press(KEY.ctrl('z'), '3 selections', 'undo restores all selections');
				await app.press(ESCAPE + KEY.ctrlHome + KEY.ctrl('f') + 'raz', '1 of 3');
				await app.press(next, '2 selections');
				await app.press(
					ESCAPE + KEY.ctrl('k') + KEY.ctrl('d') + 'y',
					shows(app, 'y dwa', 'raz', 'y'),
					'Ctrl+K Ctrl+D skips the second one',
				);
			},
			{ target: 'a.ts' },
		));

	it('Column Selection Mode selects a rectangle and concerns all tabs', () =>
		withApp({ 'a.ts': 'abcd\nabcd\nabcd', 'b.ts': 'efgh\nefgh' }, async app => {
			await app.until('b.ts');
			await app.press(KEY.ctrl('p') + 'b.ts', '┌─');
			await app.press(KEY.enter, /b\.ts ×/);
			await app.press(KEY.ctrl('p') + 'a.ts', '┌─');
			await app.press(KEY.enter, /a\.ts ×/);
			await app.until(() => !text(app).includes('┌─'));
			await choose(app, 'Column Selection Mode');
			await app.press(KEY.shiftDown + KEY.shiftRight + KEY.shiftRight, '2 selections');
			await app.press('X', /1 {2}Xcd/);
			await app.until(/2 {2}Xcd/);
			await app.press(KEY.ctrl('z'), /1 {2}abcd/);
			const { x, y } = app.find('abcd');
			await app.press(MOUSE.select({ x: x + 1, y }, { x: x + 3, y: y + 2 }), '3 selections', 'mouse');
			await app.press(KEY.nextTab, 'efgh');
			await app.press(KEY.shiftDown + KEY.shiftRight, '2 selections', 'second tab');
			await app.press(MOUSE.click(SELECTION), '✓ Column Selection Mode');
			await app.press(MOUSE.click(app.find('Column Selection Mode')), isClosed(app));
			await app.press(ESCAPE + KEY.ctrlHome + KEY.shiftDown, 'Ln 2, Col 1 (5 selected)', 'ordinary selecting');
			await app.press(MOUSE.click(SELECTION), IN_MENU);
			assert.doesNotMatch(text(app), /✓/);
		}));

	it('the key for adding a cursor with the mouse changes from Alt to Ctrl and back', () =>
		withApp(
			{ 'a.ts': 'raz\ndwa\ntrzy' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(MOUSE.ctrlClick(app.find('dwa')), 'Ln 2, Col 1', 'Ctrl moves the cursor');
				await choose(app, 'Switch to Ctrl+Click for Multi-Cursor');
				await app.press(MOUSE.ctrlClick(app.find('trzy')), '2 selections');
				await app.press(MOUSE.altClick(app.find('raz')), 'Ln 1, Col 1', 'Alt moves the cursor');
				await choose(app, 'Switch to Alt+Click for Multi-Cursor');
				await app.press(MOUSE.altClick(app.find('trzy')), '2 selections');
			},
			{ target: 'a.ts' },
		));

	it('from the find field changes the file, not the search text', () =>
		withApp(
			{ 'a.ts': 'raz\ndwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'dwa', '1 of 1');
				await choose(app, 'Copy Line Down');
				await app.until('2 of 2');
				await choose(app, 'Select All Occurrences');
				await app.until('2 selections');
				await choose(app, 'Select All');
				await app.press('raz', '1 of 1', 'the focus stayed in the field, and its text was selected');
				await app.press(KEY.escape, shows(app, 'raz', 'dwa', 'dwa'));
			},
			{ target: 'a.ts' },
		));

	it('in the terminal selects its content, and without an open file breaks nothing', () =>
		withApp({ 'kat/b.ts': '' }, async app => {
			await app.until('kat');
			for (const item of ['Copy Line Down', 'Add Next Occurrence', 'Expand Selection', 'Select All']) {
				await choose(app, item);
			}
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press('echo jeden' + KEY.enter, /^.*│jeden +$/);
			await choose(app, 'Select All');
			await app.press(KEY.ctrl('c'), () => /echo jeden\njeden/.test(copied(app).at(-1) ?? ''), 'terminal content in the clipboard');
		}));
});
