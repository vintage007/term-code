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
/** Otwiera plik, a potem skróty z listą zawężoną do `query`; wybrany jest pierwszy. */
const find = async (app: App, query: string, first: string | RegExp): Promise<void> => {
	await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
	await app.press(OPEN + query, first);
	await app.press(KEY.down, 'Space More', 'fokus na liście');
};
/** Zatwierdza nagrany skrót i czeka na jego wiersz. */
const accept = (app: App, row: RegExp): Promise<void> =>
	app.press(KEY.enter, () => hasNot(app, RECORDER)() && row.test(text(app)), String(row));
const DELETE_WHEN = 'textInputFocus && !editorReadonly';

describe('skróty klawiszowe', { concurrency: 4 }, () => {
	it('dodaje kolejny skrót do tego samego polecenia', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', /Delete Line .*Ctrl\+Shift\+K +System/);
			await app.press(ADD, RECORDER);
			await app.press(KEY.ctrl('l'), 'ctrl+l');
			await accept(app, /Delete Line .*Ctrl\+L +User/);
			assert.match(text(app), /Ctrl\+D +System/, 'domyślne zostają');
			assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', DELETE_WHEN)]);
			await app.press(KEY.ctrl('w'), /1 {2}raz/);
			await app.press(KEY.ctrl('l'), /1 {2}dwa/, 'nowy skrót działa od razu');
			await app.press(KEY.ctrl('d'), /1 {2}trzy/, 'domyślny też');
			await app.press(KEY.f1 + 'delete line', /Delete Line +Ctrl\+L/, 'paleta pokazuje skrót użytkownika');
		}));

	it('zmienia skrót, ostrzega o zajętym i przywraca domyślny', () =>
		withApp(files, async (app, fixture) => {
			await find(app, '"ctrl+b"', /Toggle Primary Side Bar.*Ctrl\+B +System/);
			await app.press(KEY.enter, RECORDER);
			await app.press(KEY.ctrl('s'), () => /1 existing command has this keybinding/.test(text(app)) && /File: Save /.test(text(app)));
			await app.press(KEY.escape, hasNot(app, 'existing command'), 'Escape czyści');
			await app.press(KEY.ctrl('o'), 'ctrl+o');
			await accept(app, /No matching keybindings/);
			assert.deepEqual(saved(fixture), [
				entry('ctrl+o', 'workbench.action.toggleSidebarVisibility'),
				entry('ctrl+b', '-workbench.action.toggleSidebarVisibility'),
			]);
			await app.press(KEY.ctrl('o'), hasNot(app, 'EXPLORER'), 'nowy skrót');
			await app.press(KEY.ctrl('o'), 'EXPLORER');
			await app.press(OPEN + KEY.ctrl('a') + 'sidebarvis' + KEY.down, 'Space More');
			await app.press(' ', 'Reset Keybinding');
			await app.press('reset' + KEY.enter, /Ctrl\+B +System/);
			assert.deepEqual(saved(fixture), []);
			await app.press(KEY.ctrl('b'), hasNot(app, 'EXPLORER'), 'domyślny znów działa');
		}));

	it('przypisuje skrót poleceniu, które go nie miało, i usuwa go', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'uppercase', 'Transform to Uppercase');
			await app.press(KEY.enter, RECORDER);
			await app.press(KEY.ctrl('k') + 'u', 'ctrl+k u');
			await accept(app, /Transform to Uppercase.*Ctrl\+K U +User/);
			await app.press(KEY.previousTab, /1 {2}raz/);
			await app.press(KEY.ctrl('a') + KEY.ctrl('k') + 'u', /1 {2}RAZ/);
			await app.press(KEY.nextTab, 'Space More');
			await app.press(KEY.backspace, hasNot(app, 'Ctrl+K U'), 'Backspace usuwa');
			assert.deepEqual(saved(fixture), []);
		}));

	it('klawisze wysłane bez czekania trafiają już w nowy stan', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', 'Delete Line');
			await app.press(ADD + KEY.ctrl('l') + KEY.enter + KEY.ctrl('w') + KEY.ctrl('l'), /1 {2}dwa/, 'zapisany skrót od razu działa');
			await app.press(OPEN + 'deleteLines' + KEY.down + KEY.backspace + KEY.backspace, /Delete Line .*Ctrl\+D +System/);
			await app.until(() => !/Ctrl\+(L|Shift\+K) /.test(text(app)), 'znikają dwa wiersze');
			await app.press(' add' + KEY.enter + KEY.ctrl('t') + KEY.enter + KEY.ctrl('w') + KEY.ctrl('t'), /1 {2}trzy/, 'z listy działań');
			assert.deepEqual(saved(fixture), [
				entry('ctrl+shift+k', '-editor.action.deleteLines', DELETE_WHEN),
				entry('ctrl+t', 'editor.action.deleteLines', 'editorTextFocus'),
			]);
		}));

	it('Escape bez nagranego klawisza rezygnuje i niczego nie zapisuje', () =>
		withApp(files, async (app, fixture) => {
			await find(app, 'deleteLines', 'Delete Line');
			await app.press(KEY.enter, RECORDER);
			await app.press('ć', "'ć' cannot be used in a keybinding.");
			await app.press(KEY.escape, hasNot(app, RECORDER));
			assert.ok(!fs.existsSync(keybindingsFile(fixture)));
		}));

	it('zmienia warunek „when” i nie przyjmuje błędnego', () =>
		withApp(
			files,
			async (app, fixture) => {
				await find(app, '@source:user', /Delete Line/);
				await app.press(KEY.ctrl('k') + KEY.ctrl('e') + ' &&', 'Unexpected end of expression');
				await app.press(KEY.enter + 'x', /│ editorTextFocus &&x +│/, 'Enter z błędem niczego nie zamyka');
				await app.press(KEY.ctrl('a') + 'editorLangId == json' + KEY.enter, () => app.tabs.includes('Keyboard Shortcuts'));
				await app.until('when editorLangId == ');
				assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', 'editorLangId == json')]);
			},
			{ keybindings: JSON.stringify([entry('ctrl+l', 'editor.action.deleteLines', 'editorTextFocus')]) },
		));

	it('szuka po naciśniętym skrócie', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(OPEN, 'Type to search in keybindings');
			await app.press(KEY.alt('k'), 'Recording Keys');
			await app.press(KEY.ctrl('q'), 'workbench.action.quit');
			assert.match(app.screen[2]!, /"ctrl\+q"/);
			await app.press(KEY.escape, hasNot(app, 'Stop Recording'));
			assert.match(app.screen[2]!, /"ctrl\+q"/, 'szukany skrót zostaje');
			await app.press(KEY.escape, 'Type to search in keybindings', 'drugi Escape czyści pole');
		}));

	it('kopiuje wpis, pokazuje polecenia z tym samym skrótem i układa listę', () =>
		withApp(files, async app => {
			await find(app, 'File: Save', /File: Save +.*Ctrl\+S/);
			const copied = Buffer.from(JSON.stringify(entry('ctrl+s', 'workbench.action.files.save'), null, '  ')).toString('base64');
			await app.press(KEY.ctrl('c'), () => app.output.includes(copied), 'wpis w schowku terminala');
			await app.press(KEY.ctrl('f') + 'nextMatchFind', /│ nextMatchFind/, 'Ctrl+F wraca do pola i zaznacza jego treść');
			await app.press(KEY.down + ' same' + KEY.enter, () => /│ "f3"/.test(app.screen[2]!), 'Show Same Keybindings');
			await app.press(KEY.up + KEY.escape, 'Type to search in keybindings', 'strzałka w górę wraca do pola');
			assert.match(app.screen[4]!, /Add Cursor Above/, 'alfabetycznie');
			await app.press(KEY.alt('p'), () => !app.screen[4]!.includes('Add Cursor Above'), 'według pierwszeństwa');
			await app.press(KEY.tab + KEY.tab + ' ', () => app.screen[4]!.includes('Add Cursor Above'), 'przycisk Sort');
			await app.press(KEY.shiftTab + ' ', 'Recording Keys', 'przycisk Record');
		}));

	it('plik JSON działa po zapisaniu, a błąd jest opisany', () =>
		withApp(files, async (app, fixture) => {
			await app.press(KEY.f1 + 'shortcuts json' + KEY.enter, 'Place your key bindings in this file');
			assert.equal(fs.statSync(keybindingsFile(fixture)).mode & 0o777, 0o600);
			await app.press(KEY.ctrl('a') + '[{"key": "ctrl+l", "command": "workbench.action.showCommands"', 'showCommands');
			await app.press(KEY.ctrl('s'), 'Problem in keybindings.json: line 1');
			await app.press(KEY.ctrl('l'), 'Add Line Comment', 'poprawne wpisy działają mimo błędu');
			await app.press(KEY.escape, hasNot(app, 'Add Line Comment'));
			fs.writeFileSync(keybindingsFile(fixture), '[{"key": "ctrl+r", "command": "nie.ma"}]');
			await app.until('nie.ma', 'karta pokazuje zmianę z zewnątrz');
			await app.press(KEY.escape, hasNot(app, 'Problem in'));
			// Skróty wczytują się osobno niż karta, więc pierwszy klawisz może jeszcze trafić w poprzednie.
			const pressing = setInterval(() => app.send(KEY.ctrl('r')), 200);
			try {
				await app.until("command 'nie.ma' not found");
			} finally {
				clearInterval(pressing);
			}
		}));

	it('zmiana z listy jest widoczna w otwartym pliku JSON, a niezapisany plik ją blokuje', () =>
		withApp(files, async (app, fixture) => {
			await app.press(KEY.f1 + 'shortcuts json' + KEY.enter, 'Place your key bindings in this file');
			await app.press(OPEN + 'deleteLines' + KEY.down + ADD, RECORDER);
			await app.press(KEY.ctrl('l'), 'ctrl+l');
			await accept(app, /Ctrl\+L +User/);
			await app.press(KEY.previousTab, '"key": "ctrl+l"');
			assert.match(app.tabs, /keybindings\.json ×/, 'zapisany');
			await app.press(' ', /keybindings\.json ●/);
			await app.press(KEY.nextTab + KEY.backspace, /unsaved/, 'odmowa zmiany');
			assert.deepEqual(saved(fixture), [entry('ctrl+l', 'editor.action.deleteLines', DELETE_WHEN)]);
		}));

	it('uszkodzonego pliku nie nadpisuje', () =>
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

	it('skrót zostaje po ponownym uruchomieniu', () =>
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

	it('dwuczęściowy skrót działa z terminala, a pojedynczy trafia do powłoki', () =>
		withApp(
			files,
			async app => {
				await app.until('a.txt');
				await app.press(KEY.ctrlJ, /│\$ +$/);
				await app.press(KEY.ctrl('t') + 'x', /│\$ .*x/, 'polecenie spoza listy VS Code nie zabiera klawisza powłoce');
				await app.press(OPEN, 'Type to search in keybindings');
			},
			{ keybindings: JSON.stringify([entry('ctrl+t', 'workbench.action.openGlobalKeybindings')]) },
		));

	it('zwykły znak przypisany przez użytkownika jest poleceniem, a pozostałe piszą', () =>
		withApp(
			files,
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press('abZcd', /1 {2}cdraz/, 'Z przechodzi na początek wiersza i usuwa wpisane');
				await app.press(KEY.f1 + 'Z', />Z/, 'poza warunkiem to zwykły znak');
			},
			{
				target: 'a.txt',
				keybindings: JSON.stringify([entry('shift+z', 'deleteAllLeft', 'editorTextFocus')]),
			},
		));

	it('nie wykonuje znaków sterujących z pliku', () =>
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

	it('mieści się w małym oknie', () =>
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
