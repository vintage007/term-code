/** Menu „Selection” z paska: pozycje z VS Code, kilka kursorów naraz i dwa przełączniki na końcu. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { copied, KEY, MOUSE, withApp, type App } from './harness.js';

const SELECTION = { x: 14, y: 0 };
/** Pozycja, której nie ma w innych menu ani nigdzie indziej na ekranie. */
const IN_MENU = 'Shrink Selection';
const PROMPT = /│\$ +$/;
/** Sam `Escape` razem z następnym klawiszem oznaczałby `Alt`. */
const ESCAPE = '\x1b[27u';
const text = (app: App): string => app.screen.join('\n');
const isClosed = (app: App) => (): boolean => !text(app).includes(IN_MENU);
/** Treść pliku widoczna obok numerów wierszy. */
const content = (app: App): string[] => app.screen.flatMap(line => /^.{2,8}\d {2}(.*)$/.exec(line)?.[1]!.trimEnd() ?? []);
const shows =
	(app: App, ...lines: string[]) =>
	(): boolean =>
		isClosed(app)() && JSON.stringify(content(app)) === JSON.stringify(lines);

/** Wybiera pozycję menu i czeka, aż menu zniknie, bo zasłania treść. */
async function choose(app: App, item: string): Promise<void> {
	await app.press(MOUSE.click(SELECTION), IN_MENU);
	await app.press(MOUSE.click(app.find(` ${item} `, 1)), isClosed(app), `menu zamknięte po „${item}”`);
}

describe('menu Selection', { concurrency: 4 }, () => {
	it('otwiera się z klawiatury, ma pozycje i skróty z VS Code i mieści się w 80×24', () =>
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
				await app.press(KEY.right, 'New Text File', 'z ostatniego menu do pierwszego');
			},
			{ target: 'a.ts', cols: 80, rows: 24 },
		));

	it('zaznacza, kopiuje i przesuwa wiersze', () =>
		withApp(
			{ 'a.ts': 'f(raz, [dwa]);\nx' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(MOUSE.click(app.find('dwa', 1)), 'Ln 1, Col 10');
				await choose(app, 'Expand Selection');
				await app.until('(3 selected)');
				await choose(app, 'Expand Selection');
				await app.until('(5 selected)', 'razem z nawiasem');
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

	it('dodaje kursory nad i pod bieżącym oraz na końcach wierszy', () =>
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

	it('zaznacza kolejne wystąpienia słowa, a szukanie zachowuje swoje opcje', () =>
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
				await app.press('x', shows(app, 'x ab x', 'A', 'x'), 'tylko całe słowo i ta sama wielkość liter');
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
				await app.press(KEY.ctrl('f'), 'of 5', 'zwykłe szukanie nie wymaga całych słów ani wielkości liter');
			},
			{ target: 'a.ts' },
		));

	it('skróty działają też w klasycznym terminalu, a Ctrl+D nadal usuwa wiersz', () =>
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
				await app.press(KEY.down + '\x1b[1;4C' + 'y', shows(app, 'x', 'y'), 'pisanie czeka na zaznaczenie');
			},
			{ target: 'a.ts' },
		));

	it('Ctrl+K D zaznacza następne wystąpienie, także z pola szukania', () =>
		withApp(
			{ 'a.ts': 'raz dwa\nraz\nraz' },
			async app => {
				const next = `${KEY.ctrl('k')}d`;
				await app.until('Ln 1, Col 1');
				await app.press(next, '(3 selected)', 'słowo pod kursorem');
				await app.press(next, '2 selections');
				await app.press(next + 'x', shows(app, 'x dwa', 'x', 'x'));
				await app.press(KEY.ctrl('z'), '3 selections', 'cofnięcie przywraca wszystkie zaznaczenia');
				await app.press(ESCAPE + KEY.ctrlHome + KEY.ctrl('f') + 'raz', '1 of 3');
				await app.press(next, '2 selections');
				await app.press(ESCAPE + KEY.ctrl('k') + KEY.ctrl('d') + 'y', shows(app, 'y dwa', 'raz', 'y'), 'Ctrl+K Ctrl+D pomija drugie');
			},
			{ target: 'a.ts' },
		));

	it('Column Selection Mode zaznacza prostokąt i dotyczy wszystkich kart', () =>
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
			await app.press(MOUSE.select({ x: x + 1, y }, { x: x + 3, y: y + 2 }), '3 selections', 'mysz');
			await app.press(KEY.nextTab, 'efgh');
			await app.press(KEY.shiftDown + KEY.shiftRight, '2 selections', 'druga karta');
			await app.press(MOUSE.click(SELECTION), '✓ Column Selection Mode');
			await app.press(MOUSE.click(app.find('Column Selection Mode')), isClosed(app));
			await app.press(ESCAPE + KEY.ctrlHome + KEY.shiftDown, 'Ln 2, Col 1 (5 selected)', 'zwykłe zaznaczanie');
			await app.press(MOUSE.click(SELECTION), IN_MENU);
			assert.doesNotMatch(text(app), /✓/);
		}));

	it('klawisz do dodawania kursora myszą zmienia się z Alt na Ctrl i z powrotem', () =>
		withApp(
			{ 'a.ts': 'raz\ndwa\ntrzy' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(MOUSE.ctrlClick(app.find('dwa')), 'Ln 2, Col 1', 'Ctrl przenosi kursor');
				await choose(app, 'Switch to Ctrl+Click for Multi-Cursor');
				await app.press(MOUSE.ctrlClick(app.find('trzy')), '2 selections');
				await app.press(MOUSE.altClick(app.find('raz')), 'Ln 1, Col 1', 'Alt przenosi kursor');
				await choose(app, 'Switch to Alt+Click for Multi-Cursor');
				await app.press(MOUSE.altClick(app.find('trzy')), '2 selections');
			},
			{ target: 'a.ts' },
		));

	it('z pola szukania zmienia plik, a nie szukany tekst', () =>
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
				await app.press('raz', '1 of 1', 'fokus został w polu, a zaznaczono jego tekst');
				await app.press(KEY.escape, shows(app, 'raz', 'dwa', 'dwa'));
			},
			{ target: 'a.ts' },
		));

	it('w terminalu zaznacza jego treść, a bez otwartego pliku nic nie psuje', () =>
		withApp({ 'kat/b.ts': '' }, async app => {
			await app.until('kat');
			for (const item of ['Copy Line Down', 'Add Next Occurrence', 'Expand Selection', 'Select All']) {
				await choose(app, item);
			}
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press('echo jeden' + KEY.enter, /^.*│jeden +$/);
			await choose(app, 'Select All');
			await app.press(KEY.ctrl('c'), () => /echo jeden\njeden/.test(copied(app).at(-1) ?? ''), 'treść terminala w schowku');
		}));
});
