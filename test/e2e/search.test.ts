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
/** Treść paska bocznego bez paska aktywności i krawędzi. */
const sideBar = (app: App): string[] => app.screen.map(line => line.slice(4).replace(/ *│.*$/, ''));
/** Wiersze listy wyników, bez licznika na końcu. */
const results = (app: App): string[] => {
	const lines = sideBar(app),
		first = lines.findIndex(line => /^ [⌄›] /.test(line));
	return first < 0 ? [] : lines.slice(first, lines.indexOf('', first)).map(line => line.trim().replace(/ {2,}/, ' '));
};
/** Komunikat zawija się w wąskim pasku, więc szukamy go w złączonym tekście. */
const says = (app: App, text: string) => (): boolean => sideBar(app).join('').replace(/\s+/g, ' ').includes(text);
/** Lista wyników zmienia się razem z treścią edytora, a zapis trwa dłużej: do jego końca karta ma znak `●`. */
const isSaved = (app: App, content: RegExp) => (): boolean => content.test(app.screen.join('\n')) && app.screen[0]!.includes('a.txt ×');
const without = (app: App, text: string) => (): boolean => !app.screen.join('\n').includes(text);

describe('wyszukiwanie w projekcie', { concurrency: 4 }, () => {
	it('szuka w trakcie pisania i pokazuje trafienia według plików', () =>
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
			await app.press(KEY.ctrl('a') + KEY.backspace, without(app, 'No results'), 'puste pole czyści wyniki');
		}));

	it('otwiera trafienie bez czekania między klawiszami', () =>
		withApp(project, async app => {
			await app.until('a.txt');
			// Wiersze: a.txt, dwa trafienia „Kot i kot”, „kotek”.
			await app.press(KEY.findInFiles + 'kot' + KEY.down.repeat(4) + KEY.enter + 'X', /2 {2}Xek/);
			assert.match(app.status, /Ln 2, Col 2/);
		}));

	it('spacja pokazuje trafienie i zwija plik, a fokus zostaje na liście', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.down + KEY.down + ' ', 'Ln 1, Col 4 (3 selected)');
			await app.press(KEY.down + ' ', 'Ln 1, Col 10 (3 selected)', 'następny klawisz nadal porusza listą');
			const [current, other] = [app.color(48, 2).bg, app.color(42, 2).bg];
			assert.notEqual(current, app.color(46, 2).bg, 'bieżące trafienie jest wyróżnione w pliku');
			assert.notEqual(other, app.color(46, 2).bg, 'pozostałe też');
			await app.press(KEY.left + ' ', () => results(app)[1]?.includes('b.ts') ?? false, 'plik się zwija');
			await app.press(KEY.right, () => results(app)[1] === 'Kot i kot', 'strzałka rozwija');
			await app.press(KEY.f6 + 'Y', 'Kot i Y', 'F6 wraca do edytora');
		}));

	it('F4 i Shift+F4 otwierają kolejne trafienia', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.f4, 'Ln 1, Col 4 (3 selected)');
			await app.press(KEY.f4 + KEY.f4, 'Ln 2, Col 4 (3 selected)');
			await app.press(KEY.f4, /b\.ts ×/);
			await app.press(KEY.shiftF4.repeat(4), /▎c\.ts ×/, 'przed pierwszym jest ostatnie');
		}));

	it('opcje włącza skrót albo Tab i spacja, a błędne wyrażenie zgłasza', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.alt('c'), '4 results in 3 files');
			await app.press(KEY.alt('w'), '3 results in 3 files');
			await app.press(KEY.tab + ' ', '4 results in 3 files', 'pierwszy Tab prowadzi do wielkości liter');
			await app.press(KEY.tab + KEY.enter, ALL);
			await app.press(KEY.tab + ' ' + KEY.shiftTab.repeat(3) + 'k(', 'Invalid regular expression');
			await app.press(KEY.backspace + '.t$', '2 results in 2 files');
		}));

	it('ogranicza pliki wzorcami i potrafi szukać w ignorowanych', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.queryDetails + '*.ts', '2 results in 2 files');
			await app.press(KEY.down + 'ui', '1 result in 1 file');
			await app.press(KEY.up + KEY.ctrl('a') + '../nie-ma', 'Search path not found');
			await app.press(KEY.ctrl('a') + '*.py', says(app, "No results found in '*.py' excluding 'ui'"), 'brak wyników');
			await app.press(KEY.ctrl('a') + KEY.backspace + KEY.down + KEY.ctrl('a') + KEY.backspace, ALL);
			await app.press(KEY.tab + ' ', '6 results in 4 files', 'plik z .gitignore');
		}));

	it('szuka w niezapisanych zmianach i odświeża wyniki w trakcie edycji', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('kot ', /●/);
			await app.press(KEY.findInFiles + 'kot', '6 results in 3 files');
			await app.press(KEY.f6 + KEY.ctrl('z').repeat(2) + KEY.ctrlEnd + 'kot kot kot', '8 results in 3 files');
			assert.equal(read(file('a.txt')), project['a.txt']);
		}));

	it('zaczyna od zaznaczenia w edytorze', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'b.ts' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.shiftRight.repeat(5) + KEY.findInFiles, '2 results in 1 file');
			assert.match(sideBar(app)[1]!, /const +Aa/);
		}));

	it('szuka w katalogu wskazanym w eksploratorze', () =>
		withApp(project, async app => {
			await app.press(' ', 'b.ts');
			await app.press(KEY.alt('F'), './src');
			await app.press('kot', '2 results in 2 files');
		}));

	it('bez katalogu szuka w otwartych plikach', () =>
		withApp(
			project,
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f1 + 'find in files' + KEY.enter, 'SEARCH');
				await app.press('kot', '3 results in 1 file');
				await app.until(says(app, 'Only open files are currently searched.'), 'wyjaśnienie');
				await app.press(KEY.ctrl('b') + 'Z', /1 {2}ZKot/);
			},
			{ target: 'a.txt' },
		));

	it('pokazuje znaki sterujące z nazwy i treści, zamiast je wykonać', () =>
		withApp({ 'zly\x1b[2J.txt': 'kot \x1b[31mczerwony\x07 \u202eodwrotny\n' }, async app => {
			await app.press(KEY.findInFiles + 'kot', '1 result in 1 file');
			assert.deepEqual(results(app), ['⌄ zly␛[2J.txt 1', 'kot ␛[31mczerwony␇ �odwro']);
		}));

	it('przerywa długie szukanie na Escape', () =>
		withApp({ 'a.txt': 'kot\n' }, async (app, { file }) => {
			await app.until('a.txt');
			createSlowFolder(file('wolne'));
			await app.press(KEY.findInFiles + 'nie ma', 'Searching...');
			await app.press(KEY.escape, 'Search was canceled');
			fs.rmSync(file('wolne'), { recursive: true });
			await app.press(KEY.ctrl('a') + 'kot', '1 result in 1 file', 'następne szukanie działa');
		}));

	it('współpracuje z eksploratorem i małym oknem', () =>
		withApp(project, async app => {
			await app.press(KEY.findInFiles + 'kot', ALL);
			await app.press(KEY.showExplorer, 'EXPLORER');
			await app.press(KEY.showExplorer + KEY.f6 + KEY.ctrl('b'), 'Show All Commands');
			await app.press(KEY.ctrl('b'), 'EXPLORER');
			await app.press(KEY.findInFiles, ALL, 'wyniki czekały');
			app.resize(30, 8);
			await app.until(() => app.screen.length === 8 && app.screen[0]!.includes('SEARCH'));
			app.resize(200, 24);
			await app.until(() => app.screen[0]!.indexOf('│') > 40, 'szeroki terminal ma szerszy pasek');
		}));
});

describe('zamiana w projekcie', { concurrency: 4 }, () => {
	it('zamienia wszystko po potwierdzeniu, a resztę plików zostawia bez zmian', () =>
		withApp({ ...project, 'crlf.txt': '\ufeffkot\r\nżółw kot\n\rkot' }, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', '8 results in 4 files');
			await app.until('// kotlis', 'lista pokazuje tekst przed zamianą i po niej');
			await app.press(KEY.ctrlAltEnter, "Replace 8 occurrences across 4 files with 'lis'?");
			await app.press(KEY.escape, without(app, 'Replace 8'), 'Escape anuluje');
			assert.equal(read(file('a.txt')), project['a.txt']);
			await app.press(KEY.tab.repeat(2) + KEY.enter, '[Replace]', 'przycisk All');
			await app.press(KEY.enter, says(app, "Replaced 8 occurrences across 4 files with 'lis'."), 'podsumowanie');
			assert.equal(read(file('a.txt')), 'lis i lis\nlisek\n');
			assert.equal(read(file('src/b.ts')), 'const x = 1;\nconst lis = x;\n');
			assert.equal(read(file('crlf.txt')), '\ufefflis\r\nżółw lis\n\rlis');
			assert.equal(read(file('wynik.log')), 'kot\n');
		}));

	it('mówi, że po zamianie mogły zostać trafienia, których nie obejmował limit', () =>
		withApp({ 'a.txt': 'kot\n'.repeat(20_001) }, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', '20000 results in 1 file');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, says(app, 'there may be more matches'), 'ostrzeżenie');
			assert.equal(read(file('a.txt')), `${'lis\n'.repeat(20_000)}kot\n`);
		}));

	it('zamienia jedno trafienie i plik, a zmianę można cofnąć', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis' + KEY.up, ALL);
			await app.press(KEY.down.repeat(3), () => results(app).length > 0);
			await app.press(KEY.replaceResult, '4 results in 3 files');
			await app.until(isSaved(app, /1 {2}lis i kot/), 'zapisana zamiana trafienia');
			assert.equal(read(file('a.txt')), 'lis i kot\nkotek\n');
			await app.press(KEY.left + KEY.f1 + 'search replace' + KEY.enter, '2 results in 2 files', 'z palety, gdy wybrany jest plik');
			await app.until(isSaved(app, /2 {2}lisek/), 'zapisana zamiana w pliku');
			assert.equal(read(file('a.txt')), 'lis i lis\nlisek\n');
			await app.press(KEY.f6 + KEY.ctrl('p') + 'a.txt' + KEY.enter + KEY.ctrl('z'), /2 {2}kotek/);
		}));

	it('używa grup wyrażenia i zachowuje wielkość liter', () =>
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

	it('nie rusza miejsc, które ktoś zmienił po wyszukaniu, i mówi o tym', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', ALL);
			fs.writeFileSync(file('a.txt'), 'inny tekst\nkotek\n');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, '2 occurrences not replaced');
			assert.equal(read(file('a.txt')), 'inny tekst\nlisek\n');
			assert.equal(read(file('src/ui/c.ts')), '// lis\n');
		}));

	it('zgłasza plik, którego nie wolno zapisać, i zmienia pozostałe', { skip: process.getuid?.() === 0 }, () =>
		withApp(project, async (app, { file }) => {
			fs.chmodSync(file('a.txt'), 0o444);
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis', ALL);
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Failed to replace in 1 of 3 files');
			assert.equal(read(file('a.txt')), project['a.txt']);
			assert.equal(read(file('src/ui/c.ts')), '// lis\n');
		}),
	);

	it('Delete usuwa trafienie z listy, więc zamiana je pomija', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.replaceInFiles + 'kot' + KEY.down + 'lis' + KEY.up, ALL);
			await app.press(KEY.down.repeat(3) + KEY.delete, '4 results in 3 files');
			await app.press(KEY.ctrlAltEnter, '[Replace]');
			await app.press(KEY.enter, 'Replaced 4');
			assert.equal(read(file('a.txt')), 'Kot i lis\nlisek\n');
		}));
});
