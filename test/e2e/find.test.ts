import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { KEY, withApp } from './harness.js';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const TEXT = 'Kot i kot\nkotek\npies\nKOT\n';
const target = { target: 'a.txt' };

describe('find in a file', { concurrency: 4 }, () => {
	it('searches while typing and moves between matches', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				// Without waiting: letters typed right after Ctrl+F must not go to the file.
				await app.press(KEY.ctrlEnd + KEY.ctrl('f') + 'kot', '1 of 4');
				assert.match(app.status, /Ln 1, Col 4 \(3 selected\)/);
				await app.press(KEY.enter, '2 of 4');
				await app.press(KEY.f3, '3 of 4');
				await app.press(KEY.shiftF3 + KEY.shiftF3 + KEY.shiftF3, '4 of 4', 'before the first one comes the last');
				await app.press(KEY.escape, () => !app.screen.join('').includes(' of 4'), 'Escape closes');
				await app.press('X', 'Ln 4, Col 2', 'typing replaces the found text');
				assert.match(app.screen.join('\n'), /4 {2}X +\n/);
			},
			target,
		));

	it('highlights matches, and the current one differently from the others', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				const plain = app.color(12, 6).bg;
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				// The find window takes a line above the content, so the file starts on the fourth one.
				const [current, other] = [app.color(11, 4).bg, app.color(17, 4).bg];
				assert.notEqual(current, other);
				assert.notEqual(other, plain);
				await app.press('x', 'No results');
				await app.until(() => app.color(17, 4).bg === plain, 'without matches there are no highlights');
			},
			target,
		));

	it('options are turned on by a shortcut or by Tab and the space bar', () =>
		withApp(
			{ 'a.txt': TEXT },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				await app.press(KEY.alt('c'), '? of 2', 'Alt+C matches case, and the selected "Kot" stops matching');
				await app.press(KEY.alt('w'), '? of 1', 'Alt+W searches for whole words');
				await app.press(KEY.alt('c') + KEY.alt('w'), /\d of 4/);
				await app.press(KEY.tab + ' ', '? of 2', 'the first Tab leads to matching case');
				await app.press('x', () => app.screen.join('').includes('? of 2'), 'letters on a button change nothing');
				await app.press(KEY.enter + KEY.shiftTab + KEY.ctrl('a') + '^k.t$', 'No results');
				await app.press(KEY.alt('r'), '? of 1', 'Alt+R turns on regular expressions');
				await app.press(KEY.enter, 'Ln 4, Col 4 (3 selected)');
				assert.equal(read(file('a.txt')), TEXT);
			},
			target,
		));

	it('replaces a single match and all of them', () =>
		withApp(
			{ 'a.txt': TEXT },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot' + KEY.ctrl('h') + 'lis', '1 of 4');
				await app.press(KEY.enter, /lis i kot/);
				await app.until('of 3');
				// Tab in order: case, words, expressions, range, preserving case, "All".
				await app.press(KEY.tab.repeat(6) + KEY.enter, 'lisek');
				await app.press(KEY.escape, () => !app.screen.join('').includes('No results'));
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), 'lis i lis\nlisek\npies\nlis\n');
				await app.press(KEY.ctrl('z'), 'kotek', 'replacing all is one undo step');
				assert.match(app.screen.join('\n'), /lis i kot/);
			},
			target,
		));

	it('starts with the selection, and editing shortcuts work in the field', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down.repeat(2) + KEY.ctrl('f'), /pies +Aa.*1 of 1/, 'the word under the cursor');
				await app.press(KEY.ctrl('c') + KEY.end + KEY.ctrl('v'), /piespies +Aa.*No results/, 'copying and pasting in the field');
				await app.press(KEY.ctrl('z') + KEY.home + KEY.backspace, /pies +Aa.*1 of 1/);
				assert.match(app.tabs, /a\.txt ×/, 'the file is unchanged');
			},
			target,
		));

	it('goes with its text to the next tab', () =>
		withApp({ 'a.txt': TEXT, 'b.txt': 'kot\n' }, async app => {
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, '4  KOT');
			await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
			await app.press('\x1b1', /[1?] of 1/, 'the window stays and counts matches in the new file');
			await app.press(KEY.ctrl('w'), /[1?] of 4/, 'after closing a tab too');
			await app.press(KEY.ctrl('w'), 'Show All Commands');
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			assert.doesNotMatch(app.screen.join(''), / of 1 /);
		}));

	it('scrolls to a match and counts very many matches', () =>
		withApp(
			{ 'a.txt': 'x\n'.repeat(25_000) + 'koniec' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'koniec', /25001 {2}koniec/);
				await app.press(KEY.ctrl('a') + 'x', '19999+');
			},
			target,
		));

	it('jumps to the match with the given number', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				await app.press(KEY.f1 + 'go to match' + KEY.enter, 'between 1 and 4');
				await app.press('9', 'Please type a number between 1 and 4');
				await app.press(KEY.backspace + '3' + KEY.enter, '3 of 4');
				assert.match(app.status, /Ln 2, Col 4/);
			},
			target,
		));

	it('an option shortcut with the window closed says what is on', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.alt('c'), 'Find options: Match Case');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 2', 'the option works after the window is opened');
			},
			target,
		));

	it('Ctrl+F from the palette in the Explorer moves the focus to the editor', () =>
		withApp({ 'a.txt': TEXT }, async app => {
			await app.press(KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.f6 + KEY.f1 + 'actions.find' + KEY.enter + 'pies', '1 of 1');
		}));
});
