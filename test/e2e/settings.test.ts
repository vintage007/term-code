import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { KEY, MOUSE, settingsFile, withApp, type App, type Fixture } from './harness.js';

const PROJECT_FILE = '.vscode/settings.json';
const project = (settings: object): Record<string, string> => ({ [PROJECT_FILE]: JSON.stringify(settings) });
const readSettings = (fixture: Fixture): Record<string, unknown> =>
	JSON.parse(fs.readFileSync(settingsFile(fixture), 'utf8')) as Record<string, unknown>;
/** Plik powstaje, zanim ma całą treść. */
const hasSettings = (fixture: Fixture): boolean =>
	fs.existsSync(settingsFile(fixture)) && fs.readFileSync(settingsFile(fixture), 'utf8').endsWith('}');
const writeSettings = (fixture: Fixture, settings: object): void => {
	fs.mkdirSync(path.dirname(settingsFile(fixture)), { recursive: true });
	fs.writeFileSync(settingsFile(fixture), JSON.stringify(settings));
};
const hasNot =
	(app: App, text: string): (() => boolean) =>
	() =>
		!app.screen.some(line => line.includes(text));
const run = async (app: App, command: string): Promise<void> => {
	await app.press(KEY.f1, 'Add Cursor Above');
	await app.press(command, new RegExp(command, 'i'));
	app.send(KEY.enter);
};
/** Tło pustej części edytora. */
const background = (app: App): number => app.color(90, 12).bg;
const DARK = 0x121314;

describe('ustawienia', { concurrency: 4 }, () => {
	it('polecenie otwiera plik, a zapisana zmiana działa od razu', () =>
		withApp({ 'a.py': 'x = 1\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'Spaces: 4');
			await run(app, 'user settings');
			await app.until(/settings\.json ×/);
			app.send(KEY.ctrl('a'), KEY.paste('{ "[python]": { "editor.tabSize": 3 } }'), KEY.ctrl('s'));
			await app.until(() => fs.readFileSync(settingsFile(fixture), 'utf8').includes('python'));
			assert.equal(fs.statSync(settingsFile(fixture)).mode & 0o777, 0o600);
			await app.press(KEY.previousTab, 'Spaces: 3');
		}));

	it('Ctrl+, otwiera ten sam plik', () =>
		withApp({ 'a.txt': '' }, async app => {
			await app.until('a.txt');
			await app.press('\x1b[44;5u', /settings\.json ×/);
		}));

	it('zmiana pliku z zewnątrz działa w otwartym programie, a usunięcie pliku ją cofa', () =>
		withApp({ 'a.txt': 'x\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'Spaces: 4');
			writeSettings(fixture, { 'editor.tabSize': 6 });
			await app.until('Spaces: 6');
			fs.rmSync(settingsFile(fixture));
			await app.until('Spaces: 4');
		}));

	it('błąd w pliku opisuje i nie przerywa pracy', () =>
		withApp(
			{ 'a.txt': 'x\n' },
			async app => {
				await app.until("'files.autoSave'");
				await app.press(KEY.enter, 'Spaces: 2');
			},
			{ settings: { 'files.autoSave': 'czasem', 'editor.tabSize': 2 } },
		));

	it('projekt ustawia wcięcia, ale nie wyłączy pytania o przeniesienie pliku', () =>
		withApp({ 'a.txt': 'x\n', 'kat/b.txt': '', ...project({ 'editor.tabSize': 7, 'explorer.confirmDragAndDrop': false }) }, async app => {
			await app.until('a.txt');
			await app.press(MOUSE.select(app.find('a.txt'), app.find('kat')), 'Are you sure you want to move');
			await app.press(KEY.escape, hasNot(app, 'Are you sure'));
			await app.press(MOUSE.click(app.find('a.txt')), 'Spaces: 7');
		}));

	it('ustawienia projektu utworzone w trakcie pracy zaczynają działać', () =>
		withApp({ 'a.txt': 'x\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'Spaces: 4');
			await run(app, 'Open Workspace Settings');
			await app.until(/settings\.json ×/);
			assert.equal(fs.readFileSync(fixture.file(PROJECT_FILE), 'utf8'), '{\n}');
			app.send(KEY.ctrl('a'), KEY.paste('{ "editor.tabSize": 5 }'), KEY.ctrl('s'));
			await app.press(KEY.previousTab, 'Spaces: 5');
		}));

	it('ustawienia projektu utworzone przez inny program też działają', () =>
		withApp({ 'a.txt': 'x\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'Spaces: 4');
			fs.mkdirSync(fixture.file('.vscode'));
			fs.writeFileSync(fixture.file(PROJECT_FILE), '{ "editor.tabSize": 5 }');
			await app.until('Spaces: 5');
		}));

	for (const [name, create] of [
		['potok', (file: string): unknown => execFileSync('mkfifo', [file])],
		['urządzenie bez końca', (file: string): void => fs.symlinkSync('/dev/zero', file)],
		['katalog', (file: string): unknown => fs.mkdirSync(file)],
	] as const) {
		it(`${name} w miejscu ustawień projektu nie zatrzymuje programu`, () =>
			withApp(
				{ 'a.txt': 'x\n' },
				async (app, fixture) => {
					await app.until('it is not a file');
					await app.until('a.txt');
					await app.press(MOUSE.click(app.find('a.txt')), 'Ln 1, Col 1');
					app.send(KEY.enter);
					app.send('y', KEY.ctrl('s'));
					await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'yx\n');
				},
				{
					prepare: ({ file }) => {
						fs.mkdirSync(file('.vscode'));
						create(file(PROJECT_FILE));
					},
				},
			));
	}

	it('odpowiedź „nie pytaj więcej” zostaje w pliku, a następne przeniesienie jest bez pytania', () =>
		withApp({ 'a.txt': '', 'b.txt': '', 'kat/c.txt': '' }, async (app, fixture) => {
			await app.until('b.txt');
			await app.press(MOUSE.select(app.find('a.txt'), app.find('kat')), "Move, Don't Ask Again");
			app.send(KEY.right, KEY.enter);
			await app.until(() => fs.existsSync(fixture.file('kat/a.txt')));
			await app.until(() => hasSettings(fixture));
			assert.deepEqual(readSettings(fixture), { 'explorer.confirmDragAndDrop': false });
			await app.until(() => app.screen.some(line => /^\W*b\.txt/.test(line.slice(4))) && app.screen.some(line => line.includes('c.txt')));
			app.send(MOUSE.select(app.find('b.txt'), app.find('kat')));
			await app.until(() => fs.existsSync(fixture.file('kat/b.txt')));
		}));

	it('ukrywa pliki w eksploratorze i szybkim otwieraniu, także z warunkiem i wyjątkiem', () =>
		withApp(
			{ 'a.ts': '', 'a.js': '', 'b.js': '', 'tajne/x.txt': '', 'tajne/jawny.txt': '' },
			async (app, fixture) => {
				await app.until('b.js');
				assert.ok(hasNot(app, 'a.js')(), 'skompilowany plik obok źródła');
				await app.press(MOUSE.click(app.find('tajne')), 'jawny.txt');
				assert.ok(hasNot(app, 'x.txt')());
				await app.press(KEY.ctrl('p') + 'js', 'b.js');
				await app.until(() => app.screen.filter(line => /\b[ab]\.js/.test(line)).length >= 2, 'wynik na liście i plik w drzewie');
				assert.ok(hasNot(app, 'a.js')());
				await app.press(KEY.escape, hasNot(app, 'Search files by name'));
				writeSettings(fixture, {});
				await app.until('a.js');
				await app.until('x.txt');
			},
			{ settings: { 'files.exclude': { '**/*.js': { when: '$(basename).ts' }, '**/tajne': true, '!tajne/jawny.txt': true } } },
		));

	it('język pliku według nazwy zmienia się w otwartym pliku', () =>
		withApp({ 'a.konf': '[x]\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'Plain Text');
			writeSettings(fixture, { 'files.associations': { '*.konf': 'ini' } });
			await app.until(/\bIni\b/i);
		}));

	it('zawija długie wiersze, a Markdown robi to domyślnie', () =>
		withApp({ 'a.txt': `${'słowo '.repeat(40)}koniec\n`, 'b.md': `${'słowo '.repeat(40)}koniec\n` }, async (app, fixture) => {
			await app.until('b.md');
			await app.press(MOUSE.click(app.find('a.txt')), /a\.txt ×/);
			assert.ok(hasNot(app, 'koniec')());
			writeSettings(fixture, { 'editor.wordWrap': 'on' });
			await app.until('koniec');
			writeSettings(fixture, {});
			await app.until(hasNot(app, 'koniec'));
			await app.press(MOUSE.click(app.find('b.md')), 'koniec');
		}));

	it('numery wierszy: brak, odległość od kursora i co dziesiąty', () =>
		withApp({ 'a.txt': Array.from({ length: 24 }, (_, i) => `w${i + 1};`).join('\n') }, async (app, fixture) => {
			const numberOf = (line: number): string | undefined =>
				/(\d*)\s*$/.exec(app.screen.find(row => row.includes(`w${line};`))!.split('w')[0]!)?.[1];
			await app.press(KEY.enter, 'w20;');
			assert.equal(numberOf(12), '12');
			writeSettings(fixture, { 'editor.lineNumbers': 'relative' });
			await app.until(() => numberOf(12) === '11');
			assert.equal(numberOf(1), '1');
			await app.press(KEY.down, () => numberOf(12) === '10' && numberOf(2) === '2');
			writeSettings(fixture, { 'editor.lineNumbers': 'interval' });
			await app.until(() => numberOf(12) === '');
			assert.deepEqual([2, 10, 20, 24].map(numberOf), ['2', '10', '20', '24']);
			writeSettings(fixture, { 'editor.lineNumbers': 'off' });
			await app.until(() => numberOf(10) === '');
		}));

	it('wyszukiwanie pomija podane pliki, a wielka litera włącza rozróżnianie', () =>
		withApp(
			{ 'a.txt': 'Kot\nkot\n', 'b.log': 'Kot\n' },
			async app => {
				await app.until('a.txt');
				await app.press(KEY.findInFiles, 'Search');
				await app.press('Kot' + KEY.enter, /1 result in 1 file/);
			},
			{ settings: { 'search.exclude': { '**/*.log': true }, 'search.smartCase': true } },
		));

	it('terminal pamięta tyle wierszy, ile podano', () =>
		withApp(
			{ 'a.txt': '' },
			async app => {
				await app.until('a.txt');
				await app.press(KEY.ctrlJ, '$ ');
				await app.press('i=0; while [ $i -lt 100 ]; do i=$((i+1)); echo "nr $i;"; done\r', 'nr 100;');
				app.send('\x1b[1;2H');
				await app.until(/nr \d+;/);
				await app.until(() => {
					const [, first] = /nr (\d+);/.exec(app.screen.find(line => /nr \d+;/.test(line)) ?? '') ?? [];
					return Number(first) > 60 && Number(first) < 90;
				}, 'najstarszy zapamiętany wiersz');
			},
			{ settings: { 'terminal.integrated.scrollback': 20 } },
		));
});

describe('ustawienia edycji', { concurrency: 4 }, () => {
	const LINES = Array.from({ length: 60 }, (_, i) => `wiersz ${i + 1};`).join('\n');
	/** Ustawienie, treść pliku, klawisze i treść po zapisie. */
	const typed: readonly (readonly [settings: object, before: string, keys: readonly string[], after: string])[] = [
		[{}, 'x\n', ['('], '(x\n'],
		[{}, '\n', ['('], '()\n'],
		[{ 'editor.autoClosingBrackets': 'never' }, '\n', ['('], '(\n'],
		[{}, '\n', ['"'], '""\n'],
		[{ 'editor.autoClosingQuotes': 'never' }, '\n', ['"'], '"\n'],
		[{}, 'a\n', [KEY.shiftRight, '('], '(a)\n'],
		[{ 'editor.autoSurround': 'never' }, 'a\n', [KEY.shiftRight, '('], '(\n'],
		[{}, 'a\n', [KEY.tab], '    a\n'],
		[{ 'editor.insertSpaces': false }, 'a\n', [KEY.tab], '\ta\n'],
		[{ 'editor.tabSize': 2 }, 'a\n', [KEY.tab], '  a\n'],
		[{ 'editor.tabSize': 2 }, '\tb\na\n', [KEY.tab], '\t\tb\na\n'],
		[{ 'editor.tabSize': 2, 'editor.detectIndentation': false }, '\tb\na\n', [KEY.down, KEY.tab], '\tb\n  a\n'],
		[{}, 'a;\n', [KEY.ctrl('k'), KEY.ctrl('c')], '// a;\n'],
		[{ 'editor.comments.insertSpace': false }, 'a;\n', [KEY.ctrl('k'), KEY.ctrl('c')], '//a;\n'],
		[{ 'files.eol': '\r\n' }, '', ['a', KEY.enter, 'b'], 'a\r\nb'],
	];
	for (const [settings, before, keys, after] of typed) {
		it(`${JSON.stringify(settings)}: ${JSON.stringify(before)} → ${JSON.stringify(after)}`, () =>
			withApp(
				{ 'a.ts': before },
				async (app, { file }) => {
					await app.until('Ln 1, Col 1');
					app.send(...keys, KEY.ctrl('s'));
					await app.until(() => fs.readFileSync(file('a.ts'), 'utf8') === after, JSON.stringify(after));
				},
				{ settings, target: 'a.ts' },
			));
	}

	it('zawija po podanej liczbie znaków', () =>
		withApp(
			{ 'a.txt': 'jeden dwa trzy cztery\n' },
			async app => {
				await app.until(/ 1 +jeden dwa\s*$/);
				await app.until(/ {5}trzy cztery\s*$/);
			},
			{ target: 'a.txt', settings: { 'editor.wordWrap': 'wordWrapColumn', 'editor.wordWrapColumn': 12 } },
		));

	it('zostawia widoczne wiersze wokół kursora i nie przewija poza koniec', () =>
		withApp(
			{ 'a.txt': LINES },
			async app => {
				await app.until('wiersz 1;');
				await app.press(KEY.ctrlEnd, 'wiersz 60;');
				assert.match(app.screen.at(-2)!, /wiersz 60;/, 'ostatni wiersz jest na dole okna');
				await app.press(KEY.up.repeat(24), /Ln 36/);
				assert.ok(app.screen.some(line => line.includes('wiersz 31;')));
			},
			{ target: 'a.txt', settings: { 'editor.cursorSurroundingLines': 5, 'editor.scrollBeyondLastLine': false } },
		));

	it('kolorowanie nawiasów można wyłączyć', () =>
		withApp({ 'a.ts': 'f((1));\n' }, async (app, fixture) => {
			const colors = (): number[] => {
				const { x, y } = app.find('f((1));');
				return [app.color(x + 1, y).fg, app.color(x + 2, y).fg];
			};
			await app.press(KEY.enter, 'f((1));');
			await app.until(() => colors()[0] !== colors()[1], 'dwa kolory');
			writeSettings(fixture, { 'editor.bracketPairColorization.enabled': false });
			await app.until(() => colors()[0] === colors()[1], 'jeden kolor');
		}));
});

describe('ustawienia zapisu', { concurrency: 4 }, () => {
	const CLEANUP = { 'files.trimTrailingWhitespace': true, 'files.insertFinalNewline': true, 'files.trimFinalNewlines': true };

	it('sprząta plik, zostawia kursor na miejscu, a cofnięcie przywraca treść', () =>
		withApp(
			{ 'a.txt': 'jeden  \ndwa\t\n\n\n\n' },
			async (app, fixture) => {
				await app.press(KEY.enter, 'Ln 1, Col 1');
				app.send('x', KEY.ctrl('s'));
				await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'xjeden\ndwa\n');
				await app.until('Ln 1, Col 2');
				await app.press(KEY.ctrl('z'), /a\.txt ●|● *a\.txt|a\.txt/);
			},
			{ settings: CLEANUP },
		));

	it('dopisuje brakujący koniec wiersza', () =>
		withApp(
			{ 'a.txt': 'jeden' },
			async (app, fixture) => {
				await app.press(KEY.enter, 'Ln 1, Col 1');
				app.send('x', KEY.ctrl('s'));
				await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'xjeden\n');
			},
			{ settings: CLEANUP },
		));

	it('automatyczny zapisuje po chwili i nie usuwa spacji spod kursora', () =>
		withApp(
			{ 'a.txt': 'a  \nb\n' },
			async (app, fixture) => {
				await app.press(KEY.enter, 'Ln 1, Col 1');
				app.send(KEY.down, KEY.end, ' ');
				await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'a\nb \n');
				await app.until('Ln 2, Col 3');
			},
			{ settings: { ...CLEANUP, 'files.autoSave': 'afterDelay', 'files.autoSaveDelay': 100 } },
		));

	it('automatyczny nie nadpisuje nowszego pliku i mówi o tym raz', () =>
		withApp(
			{ 'a.txt': 'a\n' },
			async (app, fixture) => {
				await app.press(KEY.enter, 'Ln 1, Col 1');
				app.send('x');
				await app.until('xa');
				fs.writeFileSync(fixture.file('a.txt'), 'cudze\n');
				await app.until('automatically');
				await app.press(KEY.escape, hasNot(app, 'automatically'));
				app.send('y');
				await app.until('xya');
				await new Promise(resolve => setTimeout(resolve, 900));
				assert.ok(hasNot(app, 'automatically')());
				assert.equal(fs.readFileSync(fixture.file('a.txt'), 'utf8'), 'cudze\n');
				await app.press(KEY.ctrl('s'), 'Do you want to overwrite');
				app.send(KEY.enter);
				await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'xya\n');
			},
			{ settings: { 'files.autoSave': 'afterDelay', 'files.autoSaveDelay': 600 } },
		));

	it('przy zmianie fokusu zapisuje po przejściu do eksploratora i po zmianie okna', () =>
		withApp(
			{ 'a.txt': 'a\n' },
			async (app, fixture) => {
				const content = (): string => fs.readFileSync(fixture.file('a.txt'), 'utf8');
				await app.press(KEY.enter, 'Ln 1, Col 1');
				await app.until(() => app.output.includes('\x1b[?1004h'), 'pytanie o fokus okna');
				await app.press('x', 'xa');
				assert.equal(content(), 'a\n');
				app.send(KEY.showExplorer);
				await app.until(() => content() === 'xa\n');
				await app.press(KEY.showExplorer, 'Ln 1, Col 2');
				app.send('y', '\x1b[O');
				await app.until(() => content() === 'xya\n');
			},
			{ settings: { 'files.autoSave': 'onFocusChange' } },
		));

	it('z włączonym zapisem automatycznym wyjście nie pyta o zmiany', () =>
		withApp(
			{ 'a.txt': 'a\n' },
			async (app, fixture) => {
				await app.press(KEY.enter, 'Ln 1, Col 1');
				app.send('x', KEY.ctrl('q'));
				await app.exited();
				assert.equal(fs.readFileSync(fixture.file('a.txt'), 'utf8'), 'xa\n');
				assert.ok(app.isRestored);
			},
			{ settings: { 'files.autoSave': 'afterDelay', 'files.autoSaveDelay': 60_000 } },
		));

	it('„Auto Save” z menu File trafia do pliku ustawień', () =>
		withApp({ 'a.txt': 'a\n' }, async (app, fixture) => {
			await app.until('a.txt');
			await app.press(KEY.f10, 'Auto Save');
			app.send('u');
			await app.until(() => hasSettings(fixture) && readSettings(fixture)['files.autoSave'] === 'afterDelay');
			// Dopiero skutek w edytorze znaczy, że program wczytał zapisaną zmianę.
			await app.press(KEY.enter, 'Ln 1, Col 1');
			app.send('x');
			await app.until(() => fs.readFileSync(fixture.file('a.txt'), 'utf8') === 'xa\n');
			await app.press(KEY.f10, /✓ Auto Save/);
		}));
});

describe('ustawienie motywu', { concurrency: 4 }, () => {
	it('z ustawień jest od pierwszej klatki', () =>
		withApp(
			{ 'a.ts': 'const a = 1;\n' },
			async app => {
				await app.press(KEY.enter, 'const a');
				assert.equal(background(app), 0xffffff);
			},
			{ settings: { 'workbench.colorTheme': 'Light+' } },
		));

	it('lista pokazuje go od razu, Escape przywraca poprzedni, a Enter zapamiętuje', () =>
		withApp({ 'a.ts': 'const a = 1;\n' }, async (app, fixture) => {
			await app.press(KEY.enter, 'const a');
			const keyword = (): number => {
				const { x, y } = app.find('const a');
				return app.color(x, y).fg;
			};
			await app.until(() => keyword() !== app.color(app.find(' a =').x + 1, app.find(' a =').y).fg, 'kolory składni');
			const before = keyword();
			assert.equal(background(app), DARK);
			await run(app, 'Color Theme');
			await app.press('Light+', () => background(app) === 0xffffff);
			await app.press(KEY.escape, () => background(app) === DARK);
			assert.ok(!fs.existsSync(settingsFile(fixture)));
			await app.press(KEY.ctrl('k') + KEY.ctrl('t'), 'Select Color Theme');
			await app.press('Light+', () => background(app) === 0xffffff);
			await app.press(KEY.enter, hasNot(app, 'Select Color Theme'));
			await app.until(() => hasSettings(fixture));
			assert.deepEqual(readSettings(fixture), { 'workbench.colorTheme': 'Light+' });
			await app.until(() => keyword() !== before, 'kolory składni z nowego motywu');
			assert.equal(background(app), 0xffffff);
		}));
});
