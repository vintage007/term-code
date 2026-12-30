import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { KEY, withApp, type App } from './harness.js';

const FILES = 'Search files by name';
const isOpen = (app: App): boolean => app.screen[0]!.includes('┌');
const closed = (app: App) => (): boolean => !isOpen(app);
/** Tekst wierszy listy bez ramki i pola tekstowego. */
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

describe('paleta poleceń', { concurrency: 4 }, () => {
	it('filtruje polecenia, pokazuje skróty i wykonuje wybrane', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.f1, 'File: Save All');
			await app.press('file: save', () => list(app).length === 4, 'trzy polecenia zapisu i przełącznik automatycznego');
			assert.match(list(app)[0]!, /^File: Save +Ctrl\+S$/);
			await app.press(KEY.escape, closed(app), 'Escape zamyka');
			await app.press(KEY.ctrl('p') + 'panel.ts' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X', /panel\.ts ●/);
			await app.press(KEY.f1 + 'file save' + KEY.enter, /panel\.ts ×/);
			assert.match(fs.readFileSync(file('src/panel.ts'), 'utf8'), /^Xconst panel/);
			await app.press(KEY.f1, 'recently used', 'ostatnio użyte polecenie jest pierwsze');
			assert.match(list(app)[0]!, /^File: Save +Ctrl\+S +recently used$/);
		}));

	it('wykonuje akcje edytora dostępne tylko z palety', () =>
		withApp(
			{ 'a.txt': 'zażółć\n' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('a') + KEY.f1 + 'uppercase' + KEY.enter, 'ZAŻÓŁĆ');
				await app.press(KEY.f1 + 'nie ma takiego polecenia', 'No matching commands');
				app.send(KEY.enter);
				await app.press(KEY.escape, closed(app), 'Enter bez wyniku niczego nie robi');
			},
			{ target: 'a.txt' },
		));

	it('polecenie z palety może zapytać o wartość', () =>
		withApp(
			{ 'a.txt': '\traz\n' },
			async app => {
				await app.until('Tab Size: 4');
				await app.press(KEY.f1 + 'indent using spaces' + KEY.enter, 'Select Tab Size for Current File');
				await app.press('2' + KEY.enter, 'Spaces: 2');
			},
			{ target: 'a.txt' },
		));

	it('strzałki przechodzą przez końce listy, a Ctrl+Shift+] przewija o stronę', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f1, 'Add Line Comment');
				await app.press(KEY.up, 'View: Toggle Primary Side Bar', 'w górę z pierwszej na ostatnią');
				await app.press(KEY.down, 'Add Line Comment');
				await app.press(KEY.pageDown + KEY.pageDown, () => !app.screen.join('').includes('Add Line Comment'), 'następna strona');
			},
			{ target: 'a.txt' },
		));

	it('pole tekstowe ma skróty edytora', () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			await app.press(KEY.f1 + 'jeden dwa', '>jeden dwa');
			await app.press('\x1b[127;5u', /│ >jeden +│/, 'Ctrl+Backspace usuwa słowo');
			await app.press(KEY.ctrl('a') + 'a.t', /│ a\.t +│/, 'usunięcie > przełącza na pliki');
			await app.until('file results');
			await app.press(KEY.ctrl('z'), />jeden/, 'Ctrl+Z cofa');
			await app.press('>dwa', /│ >dwa +│/, 'cofnięcie przywróciło też zaznaczenie');
			await app.press(KEY.ctrl('a') + KEY.paste('>file\nsave'), '>filesave', 'wklejenie nie dodaje wierszy');
		}));
});

describe('szybkie otwieranie', { concurrency: 4 }, () => {
	it('otwiera plik we wskazanym wierszu, bez czekania między klawiszami', () =>
		withApp(project, async app => {
			await app.until('README.md');
			await app.press(KEY.ctrl('p') + 'pan:2:7' + KEY.enter + 'Y', 'const Ydrugi');
			assert.match(app.status, /Ln 2, Col 8/);
		}));

	it('pokazuje pasujące pliki, pomija ignorowane, a wpisaną ścieżkę otwiera zawsze', () =>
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

	it('pamięta ostatnio otwarte, także zamknięte, a ponowny Ctrl+P przechodzi do następnego', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'panel' + KEY.enter, /1 {2}const panel/);
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('w'), /1 {2}const panel/);
			await app.press(KEY.ctrl('p'), 'recently opened');
			assert.deepEqual(
				list(app).map(line => line.split(' ')[0]),
				['panel.ts', 'lista.ts'],
			);
			await app.press(KEY.ctrl('p') + KEY.enter, /1 {2}lista/);
		}));

	it('mówi, że pliku z historii już nie ma', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('w'), () => !app.tabs.includes('lista.ts'));
			fs.rmSync(file('src/lista.ts'));
			await app.press(KEY.ctrl('p') + KEY.enter, "Unable to open 'lista.ts': File not found");
			await app.press(KEY.escape, () => !app.screen.join('').includes('File not found'));
			await app.press(KEY.ctrl('p'), FILES);
			assert.ok(!app.screen.join('').includes('recently opened'));
		}));

	it('działa bez otwartego katalogu', () =>
		withApp(
			{ 'a.txt': 'raz', 'b.txt': 'dwa' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('p') + 'b.t', 'No matching results');
				await app.press(KEY.ctrl('a') + file('b.txt') + KEY.enter, /1 {2}dwa/);
			},
			{ target: 'a.txt' },
		));

	it('pokazuje znaki sterujące w nazwie, zamiast je wykonać', () =>
		withApp({ 'zly\x1b[2J.txt': 'raz' }, async app => {
			await app.press(KEY.ctrl('p') + 'zly', 'file results');
			assert.match(list(app)[0]!, /^zly␛\[2J\.txt/);
			await app.press(KEY.enter, /1 {2}raz/);
		}));

	it('po zamknięciu oddaje fokus tam, gdzie był', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'lista' + KEY.enter, /1 {2}lista/);
			await app.press(KEY.ctrl('p') + 'panel', 'file results');
			await app.press(KEY.escape, closed(app));
			await app.press('Z', /1 {2}Zlista/);
			await app.press(KEY.f6 + KEY.f1, 'Add Line Comment');
			await app.press(KEY.escape, closed(app));
			await app.press(KEY.up + KEY.up + KEY.enter, /1 {2}Zlista/, 'strzałki działają w eksploratorze');
			assert.match(app.status, /Ln 1, Col 2/, 'kursor w pliku się nie ruszył');
		}));

	it('mieści się w najmniejszym oknie i reaguje na zmianę rozmiaru', () =>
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
