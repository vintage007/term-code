import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KEY, MOUSE, withApp, type App } from './harness.js';

const files = { 'a.txt': 'raz dwa\ntrzy cztery\n', 'b.txt': 'drugi\n', 'kat/c.txt': 'trzeci\n' };
const lines = (count: number): string => Array.from({ length: count }, (_, i) => `w${i + 1}.\n`).join('');
const text = (app: App): string => app.screen.join('\n');
const has = (app: App, value: string) => (): boolean => text(app).includes(value);
const hasNot = (app: App, value: string) => (): boolean => !has(app, value)();
const PROMPT = /│\$ +$/;
/** Tekst wysłany do schowka przez OSC 52. */
const copied = (app: App): string[] =>
	[...app.output.matchAll(/\x1b\]52;c;([^\x07]*)\x07/g)].map(match => Buffer.from(match[1]!, 'base64').toString());

describe('mysz', { concurrency: 4 }, () => {
	it('w eksploratorze otwiera pliki i rozwija katalogi', () =>
		withApp(files, async app => {
			await app.until('b.txt');
			await app.press(MOUSE.click(app.find('b.txt')), 'drugi');
			await app.press(KEY.up + ' ', 'raz dwa', 'fokus został na liście');
			await app.press(MOUSE.click(app.find('kat')), 'c.txt');
			await app.press(MOUSE.click(app.find('kat')), hasNot(app, 'c.txt'), 'drugie kliknięcie zwija');
			await app.press(MOUSE.doubleClick(app.find('b.txt')) + 'X', 'Xdrugi', 'podwójne kliknięcie przenosi fokus do edytora');
			const { x, y } = app.find('b.txt');
			await app.press(MOUSE.click(app.find('kat')), 'c.txt');
			await app.press(MOUSE.click({ x, y: y + 5 }) + '\x0bn' + 'nowy.txt' + KEY.enter, /nowy\.txt ×/, 'pod listą wybiera cały katalog');
			await app.until(() => app.screen.some(line => line.indexOf('nowy.txt') === x), 'plik w głównym katalogu');
		}));

	it('w edytorze ustawia kursor i zaznacza', () =>
		withApp(
			files,
			async app => {
				await app.until('Ln 1, Col 1');
				const word = app.find('cztery');
				await app.press(MOUSE.click({ x: word.x + 2, y: word.y }), 'Ln 2, Col 8');
				await app.press(MOUSE.click({ x: 90, y: 15 }), 'Ln 3, Col 1', 'pod treścią jest jej koniec');
				await app.press(MOUSE.click({ x: 90, y: word.y }), 'Ln 2, Col 12', 'za wierszem jest jego koniec');
				await app.press(MOUSE.select(word, { x: word.x + 3, y: word.y }), 'Ln 2, Col 9 (3 selected)');
				await app.press(MOUSE.doubleClick(app.find('dwa')), '(3 selected)');
				await app.press(KEY.ctrl('c'), () => copied(app).at(-1) === 'dwa', 'zaznaczone słowo w schowku');
				await app.press(MOUSE.click(app.find('trzy')).repeat(3), 'Ln 3, Col 1 (12 selected)', 'potrójne kliknięcie zaznacza wiersz');
				await app.press(MOUSE.click(word).repeat(4), 'Ln 3, Col 1 (20 selected)', 'poczwórne zaznacza wszystko');
				await app.press(KEY.left, /Ln 1, Col 1 /);
				await app.press(MOUSE.click(app.find('raz')), 'Ln 1, Col 1');
				await app.press(MOUSE.click(word), 'Ln 2, Col 6');
				await app.press(MOUSE.shiftClick(app.find('raz')), 'Ln 1, Col 1 (13 selected)', 'Shift rozciąga zaznaczenie');
				await app.press(MOUSE.click(app.find('1  raz')), 'Ln 2, Col 1 (8 selected)', 'numer wiersza zaznacza wiersz');
				await app.press('X', /1 {2}Xtrzy/, 'pisanie zastępuje zaznaczenie');
				await app.press(MOUSE.altClick(app.find('cztery')) + 'Y', /XYtrzy Ycztery/, 'Alt dodaje kursor');
			},
			{ target: 'a.txt' },
		));

	it('kółko przewija bez ruszania kursora, a przeciąganie poza okno przewija dalej', () =>
		withApp(
			{ 'a.txt': lines(200) + 'x'.repeat(300) + 'KONIEC' },
			async app => {
				await app.until('w26.');
				const middle = { x: 40, y: 10 };
				await app.press(MOUSE.wheelDown(middle).repeat(4), /│? *13 {2}w13\./);
				await app.until(hasNot(app, ' w12.'));
				assert.match(app.status, /Ln 1, Col 1/);
				await app.press(MOUSE.wheelUp(middle).repeat(9), has(app, ' w1.'));
				app.send(MOUSE.press(app.find('w5.')), MOUSE.drag({ x: 40, y: 29 }));
				await app.until('Ln 201', 'przewija, choć mysz stoi');
				app.send(MOUSE.release({ x: 40, y: 29 }));
				await app.press(MOUSE.wheelRight(middle).repeat(100), 'KONIEC');
				await app.press('Y', hasNot(app, 'w100.'), 'pisanie wraca do kursora');
				await app.until(/5 {2}Y/);
			},
			{ target: 'a.txt' },
		));

	it('przełącza i zamyka karty', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(MOUSE.click(app.find('a.txt')) + MOUSE.click(app.find('b.txt')), /b\.txt ×/);
			const tab = (name: string, dx = 0): { x: number; y: number } => ({ x: app.tabs.indexOf(name) + dx, y: 1 });
			await app.press(MOUSE.click(tab('a.txt')) + 'X', 'Xraz dwa');
			assert.match(app.tabs, /a\.txt ●/);
			await app.press(MOUSE.click(tab('b.txt', 6)), () => !app.tabs.includes('b.txt'), '× zamyka kartę w tle');
			assert.match(text(app), /Xraz dwa/, 'aktywna karta się nie zmienia');
			await app.press(MOUSE.middleClick(tab('a.txt')), 'Do you want to save the changes');
			await app.press(MOUSE.click(app.find('Cancel')), hasNot(app, 'Do you want'), 'przycisk w pytaniu');
			assert.match(app.tabs, /a\.txt ●/);
			await app.press(MOUSE.click(tab('a.txt', 6)), "Don't Save");
			await app.press(MOUSE.click({ x: 1, y: 3 }) + MOUSE.click(app.find('b.txt')), "Don't Save", 'obok pytania nic nie działa');
			await app.press(MOUSE.click(app.find("Don't Save", 3)), 'Show All Commands');
		}));

	it('menu File działa i kończy program bez śladu w powłoce', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(MOUSE.click({ x: 2, y: 0 }), 'New Text File');
			await app.press(MOUSE.click({ x: 2, y: 0 }), hasNot(app, 'New Text File'), 'drugie kliknięcie zamyka');
			await app.press(MOUSE.click({ x: 2, y: 0 }), 'Save As...');
			await app.press(
				MOUSE.click(app.find('Save As...')) + MOUSE.click({ x: 70, y: 10 }),
				hasNot(app, 'Save As...'),
				'niedostępna pozycja, potem obok',
			);
			await app.press(MOUSE.click({ x: 2, y: 0 }), 'New Text File');
			await app.press(MOUSE.click(app.find('New Text File')), /Untitled-1 ×/);
			await app.press(MOUSE.press({ x: 2, y: 0 }) + MOUSE.release({ x: 2, y: 0 }), 'Exit');
			const exit = app.find('Exit');
			app.send(MOUSE.press(exit));
			await app.until('Exit');
			assert.equal(app.exitCode, undefined, 'czeka na puszczenie przycisku');
			app.send(MOUSE.release(exit));
			await app.exited();
			assert.equal(app.exitCode, 0);
			assert.ok(app.isRestored, 'mysz wyłączona');
		}));

	it('prawy przycisk otwiera menu tego, co kliknięto', () =>
		withApp(files, async app => {
			await app.until('b.txt');
			await app.press(MOUSE.rightClick(app.find('b.txt')), 'Rename...');
			await app.press(MOUSE.click(app.find('Rename...')) + 'x' + KEY.enter, 'x.txt');
			await app.press(MOUSE.rightClick(app.find('x.txt')), 'Delete Permanently');
			await app.press(MOUSE.click(app.find('Delete Permanently')), "permanently delete 'x.txt'");
			await app.press(KEY.escape, hasNot(app, 'permanently delete'));
			await app.press(MOUSE.doubleClick(app.find('a.txt')), 'Ln 1, Col 1');
			await app.press(MOUSE.doubleClick(app.find('dwa')) + MOUSE.rightClick(app.find('dwa', 1)), 'Command Palette...');
			// Menu zasłania treść, więc trzeba poczekać, aż zniknie.
			await app.press(MOUSE.click(app.find('Cut')), () => /1 {2}raz +$/.test(app.screen[3]!) && hasNot(app, 'Paste')());
			assert.equal(copied(app).at(-1), 'dwa');
			await app.press(MOUSE.rightClick({ x: 99, y: 28 }), 'Command Palette...', 'przy krawędzi menu się mieści');
			await app.press(MOUSE.click(app.find('Paste')), /3 {2}dwa/, 'poza zaznaczeniem przenosi kursor');
		}));

	it('w liście wyboru wybiera pozycję, a kliknięcie obok ją zamyka', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(KEY.ctrl('p') + 'txt', /b\.txt.*file results|b\.txt/);
			await app.until(() => app.screen.slice(0, 6).some(line => line.includes('c.txt')), 'wyniki');
			const y = app.screen.slice(0, 6).findIndex(line => line.includes('c.txt'));
			await app.press(MOUSE.click({ x: 50, y }), 'trzeci');
			await app.press(KEY.f1, '┌─');
			await app.until(() => app.screen[20]!.includes('│'), 'paleta z listą');
			const first = app.screen[2]!;
			await app.press(MOUSE.wheelDown({ x: 50, y: 5 }).repeat(3), () => app.screen[2] !== first, 'kółko przewija listę');
			await app.press(MOUSE.click({ x: 95, y: 27 }), () => app.tabs.includes('c.txt ×') && app.status.includes('Ln 2, Col 1'));
		}));

	it('obsługuje pola i przyciski wyszukiwania w pliku i w projekcie', () =>
		withApp({ 'a.txt': 'Raz raz\ndwa\n', 'b.txt': 'raz\n' }, async app => {
			await app.until('b.txt');
			await app.press(MOUSE.click({ x: 1, y: 3 }), 'SEARCH', 'ikona na pasku aktywności');
			await app.press('raz', '3 results in 2 files');
			await app.press(MOUSE.click(app.find('Aa')), '2 results in 2 files');
			await app.press(MOUSE.click(app.find('›raz')), 'Replace');
			await app.press(MOUSE.click(app.find('Replace', 2)) + 'XY', /│? XY/);
			const match = app.screen.findLastIndex(line => /^.{4} {4}/.test(line) && line.includes('raz'));
			await app.press(MOUSE.click({ x: 10, y: match }), 'Ln 1');
			await app.press(MOUSE.doubleClick({ x: 10, y: match }) + KEY.ctrl('f'), /1 of 1|\d of \d/, 'fokus w edytorze');
			await app.press(MOUSE.click({ x: 1, y: 3 }), hasNot(app, 'SEARCH'), 'druga ikona chowa pasek');
		}));

	it('w terminalu zaznacza, kopiuje i przełącza karty', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press("echo 'jeden dwa'" + KEY.enter, /│jeden dwa/);
			const at = { ...app.find('│jeden dwa', 1) },
				word = { x: at.x + 6, y: at.y };
			const plain = app.color(word.x, word.y).bg;
			await app.press(MOUSE.doubleClick(word), () => app.color(word.x, word.y).bg !== plain, 'podwójne kliknięcie zaznacza słowo');
			assert.equal(app.color(at.x, at.y).bg, plain);
			assert.deepEqual(copied(app), [], 'samo zaznaczenie nie rusza schowka');
			await app.press(
				KEY.ctrl('c'),
				() => copied(app).at(-1) === 'dwa' && app.color(word.x, word.y).bg === plain,
				'Ctrl+C kopiuje i odznacza',
			);
			await app.press(MOUSE.select(at, { x: at.x + 4, y: at.y }) + MOUSE.rightClick(at), 'Kill Terminal');
			await app.press(MOUSE.click(app.find(' Copy', 1)), () => copied(app).at(-1) === 'jeden');
			await app.press('sleep 100' + KEY.enter, '1: sleep');
			await app.press(KEY.ctrl('c') + KEY.ctrl('c'), /│\$ +$/, 'bez zaznaczenia Ctrl+C przerywa program');
			await app.press(KEY.ctrlShiftJ, /▎ 2: /);
			await app.press(MOUSE.click(app.find(' 1: ', 1)), /▎ 1: /);
			await app.press(
				MOUSE.click(app.find('a.txt')) + MOUSE.click({ x: 60, y: 27 }) + 'echo te""raz' + KEY.enter,
				/│teraz/,
				'kliknięcie przenosi fokus',
			);
		}));

	it('w terminalu kółko przewija, a program z myszą dostaje jej zdarzenia', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press('i=1; while [ $i -le 60 ]; do echo w$i.; i=$((i+1)); done' + KEY.enter, 'w60.');
			const cell = { x: 45, y: 25 };
			await app.press(MOUSE.wheelUp(cell).repeat(5), hasNot(app, 'w60.'));
			await app.press(MOUSE.wheelDown(cell).repeat(9), 'w60.');
			await app.press("printf '\\033[?1002h\\033[?1006h'; cat" + KEY.enter, '1: cat');
			const top = app.find('TERMINAL').y + 1,
				left = app.screen[top]!.indexOf('│') + 1;
			await app.press(MOUSE.select({ x: left, y: top }, { x: 0, y: top + 2 }), '^[[<0;1;1M^[[<32;1;3M^[[<0;1;3m');
			await app.press(MOUSE.wheelUp({ x: left + 1, y: top + 1 }), '^[[<64;2;2M');
			await app.press(KEY.ctrl('c'), PROMPT);
			await app.press("printf '\\033[?1002l\\033[?1006l\\033[?1049h'; cat" + KEY.enter, hasNot(app, 'w60.'));
			await app.press(MOUSE.wheelUp(cell), '^[[A^[[A^[[A', 'program pełnoekranowy bez myszy dostaje strzałki');
			assert.ok(!app.output.includes('\x1b[?1002l'), 'program nie wyłącza myszy w terminalu użytkownika');
		}));

	it('w edytorze skrótów wybiera, zmienia i pokazuje działania', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press('\x0b\x13' + 'delete line', 'Delete Line');
			await app.press(MOUSE.doubleClick(app.find('Delete Line')), 'Press desired key combination');
			await app.press(MOUSE.click({ x: 50, y: 28 }), hasNot(app, 'Press desired'), 'kliknięcie obok przerywa nagrywanie');
			await app.press(MOUSE.rightClick(app.find('Delete Line')), 'Copy Command ID');
			await app.press(
				MOUSE.click(app.find('Copy Command ID')),
				() => copied(app).at(-1) === 'editor.action.deleteLines' && has(app, 'Record')(),
			);
			await app.press(MOUSE.click(app.find('Record')), 'Stop Recording Keys');
		}));

	it('w polach tekstowych ustawia kursor i zaznacza', () =>
		withApp(files, async app => {
			await app.until('b.txt');
			await app.press(MOUSE.click(app.find('b.txt')) + KEY.f2, () => app.cursor.y === app.find('b.txt').y);
			const name = app.find('b.txt', 5);
			await app.press(MOUSE.click(name) + '1', 'b.txt1');
			await app.press(MOUSE.select(app.find('b.txt1'), app.find('b.txt1', 1)) + 'nowy' + KEY.enter, 'nowy.txt1', 'przeciąganie zaznacza');
			await app.press(MOUSE.click(app.find('a.txt')) + KEY.f2 + 'zle' + MOUSE.click(app.find('kat')), 'c.txt', 'kliknięcie obok');
			assert.ok(!text(app).includes('zle'), 'rezygnuje ze zmiany nazwy');
			await app.press(MOUSE.doubleClick(app.find('a.txt')) + KEY.ctrl('f') + 'czx', 'No results');
			await app.press(MOUSE.click(app.find('czx', 2)) + KEY.backspace, /cx .*No results/);
			await app.press(MOUSE.click(app.find('dwa')) + 'X', 'Xdwa', 'kliknięcie treści wychodzi z okna szukania');
		}));

	it('kółko przewija listę bez zmiany wyboru', () =>
		withApp(Object.fromEntries(Array.from({ length: 60 }, (_, i) => [`f${i + 10}`, ''])), async app => {
			await app.until('f10');
			const list = { x: 10, y: 10 };
			await app.press(MOUSE.wheelDown(list).repeat(5), has(app, 'f40'));
			await app.until(hasNot(app, 'f10'));
			await app.press(KEY.down, has(app, 'f11'), 'strzałka wraca do wybranej pozycji');
			await app.press(MOUSE.wheelDown(list).repeat(50), 'f69');
			await app.press(MOUSE.click(app.find('f69')), /f69 ×/);
		}));

	it('kliknięcie zamyka powiadomienie', () =>
		withApp(
			files,
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press('\x0bN', 'Open a folder first.');
				await app.press(MOUSE.click(app.find('Open a folder')), hasNot(app, 'Open a folder'));
				assert.match(app.status, /Ln 1, Col 1/, 'kliknięcie nie trafia pod spód');
			},
			{ target: 'a.txt' },
		));

	it('kod myszy nigdy nie trafia do treści', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async app => {
				await app.until('Ln 1, Col 1');
				app.send('\x1b[<0;5', ';9M', '\x1b[<0;5;9m', '\x1b[<35;9;9M', '\x1b[<999;9;9M', '\x1b[M', ' ))', '\x1b[M#))');
				await app.press(MOUSE.click({ x: 95, y: 3 }) + 'X', 'razX');
				assert.match(app.screen[3]!, / 1 {2}razX *$/);
				assert.match(app.screen[4]!, / 2 *$/);
			},
			{ target: 'a.txt' },
		));

	it('menu mieści się w 80×24', () =>
		withApp(
			files,
			async app => {
				await app.until('a.txt');
				await app.press(MOUSE.rightClick({ x: 10, y: 20 }), 'New File...');
				await app.press(MOUSE.click(app.find('New Folder...')) + 'docs' + KEY.enter, /› docs/);
			},
			{ cols: 80, rows: 24 },
		));
});
