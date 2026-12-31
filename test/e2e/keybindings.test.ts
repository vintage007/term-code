import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { App, KEY, keybindingsFile, withApp, type Fixture } from './harness.js';

const files = { 'a.txt': 'raz\ndwa\ntrzy\n' };
const OPEN = KEY.ctrl('k') + KEY.ctrl('s');
const ADD = KEY.ctrl('k') + KEY.ctrl('a');
const RECORDER = 'Press desired key combination';

const text = (app: App): string => app.screen.join('\n');
const hasNot = (app: App, value: string) => (): boolean => !text(app).includes(value);
const saved = (fixture: Fixture): unknown => JSON.parse(fs.readFileSync(keybindingsFile(fixture), 'utf8').replace(/^\/\/.*$/gm, ''));
const entry = (key: string, command: string, when?: string): object => ({ key, command, ...(when ? { when } : {}) });
/** Opens a file and then the shortcuts with the list narrowed to `query`; the first one is selected. */
const find = async (app: App, query: string, first: string | RegExp): Promise<void> => {
	await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
	await app.press(OPEN + query, first);
	await app.press(KEY.down, 'Space More', 'focus on the list');
};
/** Confirms the recorded shortcut and waits for its line. */
const accept = (app: App, row: RegExp): Promise<void> =>
	app.press(KEY.enter, () => hasNot(app, RECORDER)() && row.test(text(app)), String(row));
const DELETE_WHEN = 'textInputFocus && !editorReadonly';

describe('keyboard shortcuts', { concurrency: 4 }, () => {
	it('adds another shortcut to the same command', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', /Delete Line .*Ctrl\+Shift\+K +System/);
			await app.press(ADD, RECORDER);
			await app.press(KEY.ctrl('l'), 'ctrl+l');
			await accept(app, /Delete Line .*Ctrl\+L +User/);
			assert.match(text(app), /Ctrl\+D +System/, 'the default ones stay');
			assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', DELETE_WHEN)]);
			await app.press(KEY.ctrl('w'), /1 {2}raz/);
			await app.press(KEY.ctrl('l'), /1 {2}dwa/, 'the new shortcut works right away');
			await app.press(KEY.ctrl('d'), /1 {2}trzy/, 'the default one too');
			await app.press(KEY.f1 + 'delete line', /Delete Line +Ctrl\+L/, "the palette shows the user's shortcut");
		}));

	it('changes a shortcut, warns about a taken one and restores the default', () =>
		withApp(files, async (app, fixture) => {
			await find(app, '"ctrl+b"', /Toggle Primary Side Bar.*Ctrl\+B +System/);
			await app.press(KEY.enter, RECORDER);
			await app.press(KEY.ctrl('s'), () => /1 existing command has this keybinding/.test(text(app)) && /File: Save /.test(text(app)));
			await app.press(KEY.escape, hasNot(app, 'existing command'), 'Escape clears');
			await app.press(KEY.ctrl('o'), 'ctrl+o');
			await accept(app, /No matching keybindings/);
			assert.deepEqual(saved(fixture), [
				entry('ctrl+o', 'workbench.action.toggleSidebarVisibility'),
				entry('ctrl+b', '-workbench.action.toggleSidebarVisibility'),
			]);
			await app.press(KEY.ctrl('o'), hasNot(app, 'EXPLORER'), 'new shortcut');
			await app.press(KEY.ctrl('o'), 'EXPLORER');
			await app.press(OPEN + KEY.ctrl('a') + 'sidebarvis' + KEY.down, 'Space More');
			await app.press(' ', 'Reset Keybinding');
			await app.press('reset' + KEY.enter, /Ctrl\+B +System/);
			assert.deepEqual(saved(fixture), []);
			await app.press(KEY.ctrl('b'), hasNot(app, 'EXPLORER'), 'the default works again');
		}));

	it('assigns a shortcut to a command that had none, and removes it', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'uppercase', 'Transform to Uppercase');
			await app.press(KEY.enter, RECORDER);
			await app.press(KEY.ctrl('k') + 'u', 'ctrl+k u');
			await accept(app, /Transform to Uppercase.*Ctrl\+K U +User/);
			await app.press(KEY.previousTab, /1 {2}raz/);
			await app.press(KEY.ctrl('a') + KEY.ctrl('k') + 'u', /1 {2}RAZ/);
			await app.press(KEY.nextTab, 'Space More');
			await app.press(KEY.backspace, hasNot(app, 'Ctrl+K U'), 'Backspace deletes');
			assert.deepEqual(saved(fixture), []);
		}));

	it('keys sent without waiting already hit the new state', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', 'Delete Line');
			await app.press(ADD + KEY.ctrl('l') + KEY.enter + KEY.ctrl('w') + KEY.ctrl('l'), /1 {2}dwa/, 'a saved shortcut works right away');
			await app.press(OPEN + 'deleteLines' + KEY.down + KEY.backspace + KEY.backspace, /Delete Line .*Ctrl\+D +System/);
			await app.until(() => !/Ctrl\+(L|Shift\+K) /.test(text(app)), 'two lines disappear');
			await app.press(
				' add' + KEY.enter + KEY.ctrl('t') + KEY.enter + KEY.ctrl('w') + KEY.ctrl('t'),
				/1 {2}trzy/,
				'from the list of actions',
			);
			assert.deepEqual(saved(fixture), [
				entry('ctrl+shift+k', '-editor.action.deleteLines', DELETE_WHEN),
				entry('ctrl+t', 'editor.action.deleteLines', 'editorTextFocus'),
			]);
		}));

	it('Escape without a recorded key cancels and saves nothing', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', 'Delete Line');
			await app.press(KEY.enter, RECORDER);
			await app.press('ć', "'ć' cannot be used in a keybinding.");
			await app.press(KEY.escape, hasNot(app, RECORDER));
			assert.ok(!fs.existsSync(keybindingsFile(fixture)));
		}));

	it('changes the "when" condition and does not accept an invalid one', () =>
		withApp(
			files,
			async (app, fixture) => {
				await find(app, '@source:user', /Delete Line/);
				await app.press(KEY.ctrl('k') + KEY.ctrl('e') + ' &&', 'Unexpected end of expression');
				await app.press(KEY.enter + 'x', /│ editorTextFocus &&x +│/, 'Enter with an error closes nothing');
				await app.press(KEY.ctrl('a') + 'editorLangId == json' + KEY.enter, () => app.tabs.includes('Keyboard Shortcuts'));
				await app.until('when editorLangId == ');
				assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', 'editorLangId == json')]);
			},
			{ keybindings: JSON.stringify([entry('ctrl+l', 'editor.action.deleteLines', 'editorTextFocus')]) },
		));

	it('searches by a pressed shortcut', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(OPEN, 'Type to search in keybindings');
			await app.press(KEY.alt('k'), 'Recording Keys');
			await app.press(KEY.ctrl('q'), 'workbench.action.quit');
			assert.match(app.screen[2]!, /"ctrl\+q"/);
			await app.press(KEY.escape, hasNot(app, 'Stop Recording'));
			assert.match(app.screen[2]!, /"ctrl\+q"/, 'the searched shortcut stays');
			await app.press(KEY.escape, 'Type to search in keybindings', 'the second Escape clears the field');
		}));

	it('copies an entry, shows commands with the same shortcut and sorts the list', () =>
		withApp(files, async app => {
			await find(app, 'File: Save', /File: Save +.*Ctrl\+S/);
			const copied = Buffer.from(JSON.stringify(entry('ctrl+s', 'workbench.action.files.save'), null, '  ')).toString('base64');
			await app.press(KEY.ctrl('c'), () => app.output.includes(copied), "entry in the terminal's clipboard");
			await app.press(KEY.ctrl('f') + 'nextMatchFind', /│ nextMatchFind/, 'Ctrl+F goes back to the field and selects its content');
			await app.press(KEY.down + ' same' + KEY.enter, () => /│ "f3"/.test(app.screen[2]!), 'Show Same Keybindings');
			await app.press(KEY.up + KEY.escape, 'Type to search in keybindings', 'the up arrow goes back to the field');
			assert.match(app.screen[4]!, /Add Cursor Above/, 'alphabetically');
			await app.press(KEY.alt('p'), () => !app.screen[4]!.includes('Add Cursor Above'), 'by precedence');
			await app.press(KEY.tab + KEY.tab + ' ', () => app.screen[4]!.includes('Add Cursor Above'), 'Sort button');
			await app.press(KEY.shiftTab + ' ', 'Recording Keys', 'Record button');
		}));

	it('the JSON file works after it is saved, and an error is described', () =>
		withApp(files, async (app, fixture) => {
			await app.press(KEY.f1 + 'shortcuts json' + KEY.enter, 'Place your key bindings in this file');
			assert.equal(fs.statSync(keybindingsFile(fixture)).mode & 0o777, 0o600);
			await app.press(KEY.ctrl('a') + '[{"key": "ctrl+l", "command": "workbench.action.showCommands"', 'showCommands');
			await app.press(KEY.ctrl('s'), 'Problem in keybindings.json: line 1');
			await app.press(KEY.ctrl('l'), 'Add Line Comment', 'valid entries work despite an error');
			await app.press(KEY.escape, hasNot(app, 'Add Line Comment'));
			fs.writeFileSync(keybindingsFile(fixture), '[{"key": "ctrl+r", "command": "nie.ma"}]');
			await app.until('nie.ma', 'the tab shows a change from outside');
			await app.press(KEY.escape, hasNot(app, 'Problem in'));
			// Shortcuts load separately from the tab, so the first key may still hit the previous ones.
			const pressing = setInterval(() => app.send(KEY.ctrl('r')), 200);
			try {
				await app.until("command 'nie.ma' not found");
			} finally {
				clearInterval(pressing);
			}
		}));

	it('a change from the list is visible in the open JSON file, and an unsaved file blocks it', () =>
		withApp(files, async (app, fixture) => {
			await app.press(KEY.f1 + 'shortcuts json' + KEY.enter, 'Place your key bindings in this file');
			await app.press(OPEN + 'deleteLines' + KEY.down + ADD, RECORDER);
			await app.press(KEY.ctrl('l'), 'ctrl+l');
			await accept(app, /Ctrl\+L +User/);
			await app.press(KEY.previousTab, '"key": "ctrl+l"');
			assert.match(app.tabs, /keybindings\.json ×/, 'saved');
			await app.press(' ', /keybindings\.json ●/);
			await app.press(KEY.nextTab + KEY.backspace, /unsaved/, 'change refused');
			assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', DELETE_WHEN)]);
		}));

	it('does not overwrite a damaged file', () =>
		withApp(
			files,
			async (app, fixture) => {
				await app.until('Problem in keybindings.json');
				await app.press(KEY.escape, hasNot(app, 'Problem in'));
				await find(app, 'deleteLines', 'Delete Line');
				await app.press(KEY.backspace, 'Unable to change the keybinding');
				assert.equal(fs.readFileSync(keybindingsFile(fixture), 'utf8'), '[{"key": ');
			},
			{ keybindings: '[{"key": ' },
		));

	it('a shortcut stays after a restart', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', 'Delete Line');
			await app.press(ADD, RECORDER);
			await app.press(KEY.ctrl('l'), 'ctrl+l');
			await accept(app, /Ctrl\+L +User/);
			app.send(KEY.ctrl('q'));
			await app.exited();
			const next = new App(fixture, 'a.txt');
			try {
				await next.press(KEY.ctrl('l'), /1 {2}dwa/);
			} finally {
				next.kill('SIGKILL');
			}
		}));

	it('a two-part shortcut works from the terminal, and a single one goes to the shell', () =>
		withApp(
			files,
			async app => {
				await app.until('a.txt');
				await app.press(KEY.ctrlJ, /│\$ +$/);
				await app.press(KEY.ctrl('t') + 'x', /│\$ .*x/, 'a command outside the VS Code list does not take a key from the shell');
				await app.press(OPEN, 'Type to search in keybindings');
			},
			{ keybindings: JSON.stringify([entry('ctrl+t', 'workbench.action.openGlobalKeybindings')]) },
		));

	it('an ordinary character assigned by the user is a command, and the others type', () =>
		withApp(
			files,
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press('abZcd', /1 {2}cdraz/, 'Z goes to the start of the line and removes what was typed');
				await app.press(KEY.f1 + 'Z', />Z/, 'outside the condition it is an ordinary character');
			},
			{
				target: 'a.txt',
				keybindings: JSON.stringify([entry('shift+z', 'deleteAllLeft', 'editorTextFocus')]),
			},
		));

	it('does not execute control characters from the file', () =>
		withApp(
			files,
			async app => {
				await find(app, '@source:user', '␛]0;zly');
				await app.press(' ', 'Copy Command ID');
				assert.ok(!app.output.includes('\x1b]0;zly'));
				await app.press(KEY.escape, hasNot(app, 'Copy Command ID'));
				await app.press(KEY.ctrl('r'), "command '␛]0;zly");
				assert.ok(!app.output.includes('\x1b]0;zly'));
			},
			{ keybindings: JSON.stringify([entry('ctrl+r', '\x1b]0;zly\x07')]) },
		));

	it('fits in a small window', () =>
		withApp(
			files,
			async app => {
				await find(app, 'deleteLines', 'Delete Line');
				app.resize(30, 8);
				await app.until(() => app.screen.length === 8 && text(app).includes('Delete'));
				await app.press(KEY.enter, 'Press desired');
				await app.press(KEY.escape, hasNot(app, 'Press desired'));
				app.resize(130, 24);
				await app.until(/Command +Keybinding +When +Source/);
			},
			{ cols: 80, rows: 24 },
		));
});
