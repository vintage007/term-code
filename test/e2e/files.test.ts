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
/** Katalog obok otwartego projektu. */
const addSibling = ({ root }: Fixture, name: string, files: Record<string, string>): string => {
	const folder = path.join(root, name);
	fs.mkdirSync(folder);
	for (const [file, content] of Object.entries(files)) {
		fs.writeFileSync(path.join(folder, file), content);
	}
	return folder;
};

describe('menu File', { concurrency: 4 }, () => {
	it('otwiera się z klawiatury, pokazuje skróty i mieści w 80×24', () =>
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
				await app.press(KEY.escape, hasNot(app, 'New Text File'), 'Escape zamyka');
				await app.press(KEY.alt('f'), 'New Text File', 'Alt+F');
				await app.press(KEY.f10, hasNot(app, 'New Text File'), 'F10 drugi raz zamyka');
				await app.press(KEY.f1 + 'application menu' + KEY.enter, 'New Text File', 'z palety');
			},
			{ cols: 80, rows: 24 },
		));

	it('litera wybiera pozycję, a następne klawisze trafiają już do pliku', () =>
		withApp(project, async app => {
			await app.until('plik.txt');
			await app.press(KEY.f10 + 'nnotatka', /1 {2}notatka/);
			assert.match(app.tabs, /Untitled-1 ●/);
			assert.match(app.screen[0]!, /^ File {2}Edit {2}Selection +Untitled-1 - projekt - term-code/);
		}));

	it('działa w najmniejszym oknie', () =>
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

describe('pliki w eksploratorze', { concurrency: 4 }, () => {
	it('tworzy plik w zaznaczonym katalogu, a pisać można od razu', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(NEW_FILE + 'nowy.ts' + KEY.enter + 'let x;', /1 {2}let x;/);
			assert.match(app.tabs, /nowy\.ts ●/);
			await app.press(KEY.ctrl('s'), /nowy\.ts ×/);
			assert.equal(read(file('src/nowy.ts')), 'let x;');
			await app.until(/ nowy\.ts +│/, 'widać go w drzewie');
		}));

	it('tworzy plik obok otwartego, także gdy fokus jest w edytorze', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press(NEW_FILE + 'c.ts' + KEY.enter, /c\.ts ×/);
			assert.ok(fs.existsSync(file('src/c.ts')), 'plik w tym samym katalogu');
		}));

	it('strzałka w górę zaznacza cały katalog, więc nowy powstaje w nim', () =>
		withApp({ 'src/a.ts': '' }, async (app, { file }) => {
			await app.until('src');
			await app.press(KEY.up + NEW_FOLDER + 'docs/plan' + KEY.enter, () => app.screen.some(line => / plan +│/.test(line)));
			assert.ok(fs.statSync(file('docs/plan')).isDirectory());
			await app.press(NEW_FILE + 'a/b.md' + KEY.enter, /b\.md ×/, 'plik razem z katalogiem');
			assert.equal(read(file('docs/plan/a/b.md')), '');
		}));

	it('wyjaśnia, dlaczego nazwa jest zła, i niczego nie tworzy', () =>
		withApp(project, async (app, { file, root }) => {
			await app.until('plik.txt');
			await app.press(KEY.up + NEW_FILE + 'plik.txt', 'already exists');
			await app.press(KEY.ctrl('a') + '../obok.txt' + KEY.enter, 'not valid as', 'Enter nie zatwierdza');
			await app.press(KEY.ctrl('a') + KEY.backspace + KEY.enter, 'be provided');
			await app.press(KEY.escape, hasNot(app, 'be provided'));
			assert.deepEqual(fs.readdirSync(file('.')).sort(), ['plik.txt', 'src']);
			assert.ok(!fs.existsSync(path.join(root, 'obok.txt')));
			await app.press(KEY.down + KEY.down + KEY.enter, /1 {2}raz/, 'lista znów działa');
		}));

	it('zmienia nazwę otwartego pliku i zachowuje niezapisane zmiany', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('XY', /1 {2}XYraz/);
			await app.press(KEY.showExplorer + KEY.f2 + 'nowa' + KEY.enter, /nowa\.txt ●/, 'zaznaczona jest nazwa bez rozszerzenia');
			assert.ok(!fs.existsSync(file('plik.txt')));
			assert.equal(read(file('nowa.txt')), 'raz\n');
			await app.press(KEY.ctrl('s'), /nowa\.txt ×/);
			assert.equal(read(file('nowa.txt')), 'XYraz\n');
			assert.ok(!fs.existsSync(file('plik.txt')), 'zapis nie przywraca starej nazwy');
			await app.press(KEY.showExplorer + 'Z', /1 {2}XYZraz/, 'kursor został na miejscu');
		}));

	it('nie nadpisuje cudzych zmian po zmianie nazwy', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X', /●/);
			fs.writeFileSync(file('plik.txt'), 'cudze');
			fs.utimesSync(file('plik.txt'), new Date(), new Date(Date.now() + 5000));
			await app.press(KEY.showExplorer + KEY.f2 + 'nowa' + KEY.enter, /nowa\.txt ●/);
			await app.press(KEY.ctrl('s'), '[Overwrite]');
			assert.equal(read(file('nowa.txt')), 'cudze');
		}));

	it('zmiana nazwy katalogu przenosi otwarte z niego pliki', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press('X' + KEY.ctrl('p') + 'b.ts' + KEY.enter, /const b/);
			await app.press(KEY.showExplorer + KEY.left + KEY.f2 + 'lib' + KEY.enter, /lib › b\.ts/);
			await app.press(KEY.ctrl('k') + 's', /a\.ts × .b\.ts ×/);
			assert.equal(read(file('lib/a.ts')), 'Xconst a = 1;\n');
			assert.ok(!fs.existsSync(file('src')));
		}));

	it('usuwa po potwierdzeniu i zamyka kartę', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.showExplorer + KEY.backspace, has(app, "permanently delete 'plik.txt'?", '[Delete]', 'irreversible'));
			await app.press(KEY.escape, hasNot(app, 'irreversible'));
			assert.ok(fs.existsSync(file('plik.txt')), 'Escape anuluje');
			await app.press(KEY.delete, '[Delete]');
			await app.press(KEY.enter, hasNot(app, 'plik.txt'));
			assert.ok(!fs.existsSync(file('plik.txt')));
			await app.press(KEY.backspace, "permanently delete 'src' and its", 'zaznaczony jest następny');
		}));

	it('ostrzega przed utratą niezapisanych zmian w katalogu', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press('X', /●/);
			await app.press(KEY.showExplorer + KEY.left + KEY.delete, 'with unsaved changes in 1');
			await app.press(KEY.enter, () => !app.tabs.includes('a.ts'), 'karta znika bez drugiego pytania');
			assert.ok(!fs.existsSync(file('src')));
		}));

	it('z menu usuwa aktywny plik, a nie zaznaczony wcześniej w eksploratorze', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.showExplorer + KEY.up + KEY.showExplorer + KEY.f10 + 'd', "permanently delete 'plik.txt'?");
			await app.press(KEY.enter, hasNot(app, 'plik.txt'));
			assert.ok(fs.existsSync(file('src/a.ts')));
		}));

	it('mówi, dlaczego nie utworzył, nie zmienił nazwy i nie usunął pliku', { skip: process.getuid?.() === 0 }, () =>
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
				await app.until(/ plik\.txt +│/, 'zostaje na liście');
			} finally {
				fs.chmodSync(file('.'), 0o700);
			}
		}),
	);

	it('pokazuje znaki sterujące w nazwie, zamiast je wykonać', () =>
		withApp({ 'zly\x1b[2J.txt': 'raz' }, async (app, { file }) => {
			await app.until('zly␛[2J.txt');
			await app.press(KEY.f2 + KEY.home + 'X', /Xzly␛\[2J\.txt/);
			await app.press(KEY.escape, hasNot(app, 'Xzly'));
			await app.press(KEY.delete, "delete 'zly␛[2J.txt'?");
			await app.press(KEY.enter, hasNot(app, 'zly'));
			assert.deepEqual(fs.readdirSync(file('.')), []);
		}));
});

describe('otwieranie i zapis pod nazwą', { concurrency: 4 }, () => {
	for (const [name, keys, title] of [
		['Ctrl+O', KEY.ctrl('o'), 'Open File or Folder'],
		['Ctrl+K Ctrl+O', OPEN_FOLDER, 'Open Folder'],
	] as const) {
		it(`${name} otwiera inny katalog w miejsce bieżącego`, () =>
			withApp(project, async (app, fixture) => {
				addSibling(fixture, 'drugi', { 'inny.txt': 'z drugiego' });
				await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
				await app.press(keys, has(app, title, 'projekt', 'drugi'), 'lista zaczyna się od sąsiednich katalogów');
				await app.press('drugi' + KEY.enter, /drugi\/ +│/);
				await app.press(KEY.enter, /DRUGI/, 'nazwa katalogu w eksploratorze');
				assert.doesNotMatch(app.tabs, /plik\.txt/, 'karty poprzedniego znikają');
				await app.press(KEY.ctrl('p') + 'txt', 'inny.txt  ');
				assert.doesNotMatch(text(app), /plik\.txt/, 'szybkie otwieranie zna tylko nowy katalog');
				await app.press(KEY.enter, /1 {2}z drugiego/);
			}));
	}

	it('przed zmianą katalogu pyta o niezapisane pliki i można się rozmyślić', () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', { 'inny.txt': '' });
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press('X' + OPEN_FOLDER, 'Enter: Open');
			await app.press('drugi' + KEY.enter, /drugi\/ +│/);
			await app.press(KEY.enter, '[Save]');
			await app.press(KEY.escape, hasNot(app, '[Save]'));
			assert.match(app.tabs, /plik\.txt ●/, 'wszystko zostaje');
			assert.match(app.screen[2]!, /PROJEKT/);
		}));

	it('Ctrl+O otwiera wybrany plik i zostawia katalog; ~ prowadzi do katalogu domowego', () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', { 'inny.txt': 'z drugiego' });
			await app.until('plik.txt');
			await app.press(KEY.ctrl('o'), 'Enter: Open');
			await app.press('projekt' + KEY.enter, has(app, '│ ..', '│ src', '│ plik.txt'), 'katalogi i pliki');
			await app.press(KEY.ctrl('a') + '~', has(app, 'dane', 'drugi', 'projekt'), 'katalog domowy');
			await app.press('dru' + KEY.enter, 'inny.txt');
			await app.press(KEY.down, 'Enter: Select');
			await app.press(KEY.down + KEY.up + KEY.down + KEY.enter + 'X', /1 {2}Xz drugiego/, 'pisać można od razu');
			assert.match(app.screen[2]!, /PROJEKT/);
		}));

	it('mówi, że ścieżka nie istnieje, i proponuje utworzenie katalogu', () =>
		withApp(project, async (app, { root }) => {
			await app.until('plik.txt');
			await app.press(KEY.ctrl('o') + 'brak.txt' + KEY.enter, 'Please enter a path that exists.');
			await app.press(KEY.escape, hasNot(app, 'Enter: Open'));
			await app.press(OPEN_FOLDER + 'nowy' + KEY.enter, has(app, 'nowy does not exist', 'Escape: Cancel'));
			await app.press(KEY.enter, 'NOWY');
			assert.ok(fs.statSync(path.join(root, 'nowy')).isDirectory());
		}));

	it('nowy plik bez nazwy dostaje ją przy zapisie', () =>
		withApp(project, async (app, { file }) => {
			await app.until('plik.txt');
			await app.press(KEY.ctrl('n') + 'treść' + KEY.ctrl('n') + 'drugi', /Untitled-1 ● .Untitled-2 ●/);
			await app.press(KEY.ctrl('s'), has(app, 'Save As', 'projekt/Untitled-2'));
			await app.press('notatki.md' + KEY.enter + '!', /notatki\.md ●/, 'następny klawisz trafia już do pliku');
			assert.equal(read(file('notatki.md')), 'drugi');
			assert.match(app.status, /Markdown/);
			await app.press(KEY.ctrl('s'), /notatki\.md ×/);
			assert.equal(read(file('notatki.md')), 'drugi!');
		}));

	it('pyta przed nadpisaniem istniejącego pliku', () =>
		withApp(project, async (app, { file }) => {
			await app.press(KEY.ctrl('p') + 'a.ts' + KEY.enter, /const a/);
			await app.press(KEY.saveAs, 'Save As');
			await app.press('b' + KEY.enter, 'b.ts already exists. Are you sure you want to overwrite it?', 'zaznaczona jest sama nazwa');
			await app.press(KEY.escape, 'Save As', 'Escape wraca do wyboru nazwy');
			assert.equal(read(file('src/b.ts')), project['src/b.ts']);
			await app.press(KEY.enter, 'already exists');
			await app.press(KEY.enter, /b\.ts ×/);
			assert.equal(read(file('src/b.ts')), project['src/a.ts']);
			assert.equal(read(file('src/a.ts')), project['src/a.ts'], 'pierwowzór zostaje');
			assert.doesNotMatch(app.tabs, /a\.ts/);
		}));

	it('zamyka katalog', () =>
		withApp(project, async app => {
			await app.press(KEY.ctrl('p') + 'plik.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(CLOSE_FOLDER, () => !app.tabs.includes('EXPLORER') && !app.tabs.includes('plik.txt'));
			await app.press(NEW_FOLDER, 'Open a folder first.');
			await app.press(KEY.escape, hasNot(app, 'Open a folder first.'));
			await app.press(NEW_FILE + 'x', /Untitled-1 ●/, 'New File tworzy plik bez nazwy');
		}));

	it('przy wyjściu pyta o plik bez nazwy, a po zerwaniu połączenia zachowuje jego treść', async () => {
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

	it('zmiana katalogu nie kończy terminala', () =>
		withApp(project, async (app, fixture) => {
			addSibling(fixture, 'drugi', {});
			await app.until('plik.txt');
			await app.press(KEY.ctrlJ, /│\$/);
			await app.press('A=zyje' + KEY.enter + OPEN_FOLDER, 'Enter: Open', 'skrót działa także z terminala');
			await app.press('drugi' + KEY.enter, /drugi\/ +│/);
			await app.press(KEY.enter, 'DRUGI');
			await app.press(KEY.ctrlJ + 'echo $A-nadal' + KEY.enter, 'zyje-nadal');
		}));
});
