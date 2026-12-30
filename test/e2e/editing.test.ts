import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { KEY, withApp } from './harness.js';

const CODE = 'export function suma(a: number, b: number) {\n\treturn a + b;\n}\n';
const lines = (count: number): string => Array.from({ length: count }, (_, i) => `wiersz ${i + 1}`).join('\n');
const read = (file: string): string => fs.readFileSync(file, 'utf8');

describe('edycja', { concurrency: 4 }, () => {
	it('otwiera katalog, edytuje plik i zapisuje go', () =>
		withApp({ 'src/app.ts': CODE, 'README.md': '# Projekt\n' }, async (app, { file }) => {
			await app.until('README.md');
			assert.ok(
				app.screen.findIndex(line => line.includes('src')) < app.screen.findIndex(line => line.includes('README.md')),
				'katalogi są przed plikami',
			);
			await app.press(KEY.enter + KEY.down + KEY.enter, 'Ln 1, Col 1');
			assert.match(app.tabs, /app\.ts ×/);
			assert.match(app.status, /Tab Size: 4 {2}UTF-8 {2}LF {2}TypeScript/);
			await app.press('let x;\r', /app\.ts ●/);
			await app.press(KEY.ctrl('s'), /app\.ts ×/);
			assert.equal(read(file('src/app.ts')), `let x;\n${CODE}`);
		}));

	it('koloruje składnię i pokazuje kursor w miejscu pisania', () =>
		withApp(
			{ 'a.ts': CODE },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.until(() => app.color(7, 3).fg !== app.color(14, 3).fg, 'różne kolory słów kluczowych i nazw');
				await app.press(KEY.down + KEY.end, 'Ln 2, Col 15');
				assert.deepEqual(app.cursor, { x: 4 + 7 + 4 + 'return a + b;'.length, y: 4 });
			},
			{ target: 'a.ts' },
		));

	it('polecenia edytora działają jak w VS Code', () =>
		withApp(
			{ 'a.ts': 'const a = 1;\nconst b = 2;\n' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('\x1f', '// const a = 1;', 'Ctrl+/ komentuje wiersz');
				await app.press(KEY.ctrl('z'), /1 {2}const a = 1;/, 'Ctrl+Z cofa');
				await app.press('\x1b[1;5C', 'Col 6', 'Ctrl+strzałka przechodzi o słowo');
				await app.press(KEY.ctrlHome + '\x1b[1;3B', /1 {2}const b = 2;/, 'Alt+strzałka przesuwa wiersz');
				await app.press(KEY.ctrl('a'), '(26 selected)', 'Ctrl+A zaznacza wszystko');
				await app.press('if (x) {', '{}', 'nawias domyka się sam');
				await app.press(KEY.enter, 'Ln 2, Col 5', 'Enter w nawiasie dodaje wcięcie');
				await app.press(KEY.ctrl('s'), /a\.ts ×/);
				assert.equal(read(file('a.ts')), 'if (x) {\n    \n}');
			},
			{ target: 'a.ts' },
		));

	it('Ctrl+D usuwa wiersz w pliku, a w polu szukania nic nie zmienia', () =>
		withApp(
			{ 'a.txt': 'raz\ndwa\ntrzy\ncztery\n' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down + KEY.ctrl('d'), /2 {2}trzy/, 'wiersz z kursorem');
				await app.press(KEY.shiftDown + KEY.shiftRight + KEY.ctrl('d'), /1 {2}raz/, 'wszystkie zaznaczone wiersze');
				await app.until(() => !app.screen.join('').includes('trzy') && !app.screen.join('').includes('cztery'));
				await app.press(KEY.ctrl('z'), /3 {2}cztery/, 'Ctrl+Z cofa');
				await app.press(KEY.ctrl('f') + 'raz' + KEY.ctrl('d'), '1 of 1');
				await app.press(KEY.escape, () => !app.screen.join('').includes(' of 1'));
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), 'raz\ntrzy\ncztery\n');
			},
			{ target: 'a.txt' },
		));

	it('cofnięcie przywraca zaznaczenie i kursory sprzed zmiany, a ponowienie te po niej', () =>
		withApp(
			{ 'a.txt': 'raz dwa\nraz dwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight.repeat(3) + 'X', /1 {2}X dwa/);
				await app.press(KEY.ctrl('z'), 'Ln 1, Col 4 (3 selected)');
				await app.press(KEY.ctrl('y'), /1 {2}X dwa/);
				await app.until(/Ln 1, Col 2 +(?!\()/);
				await app.press(KEY.ctrl('z') + 'Y', /1 {2}Y dwa/, 'pisanie znów zastępuje zaznaczenie');
				await app.press(KEY.ctrlHome + '\x1b[1;4B' + '-', /2 {2}-raz dwa/, 'Shift+Alt+↓ dodaje kursor');
				await app.press(KEY.ctrlEnd, 'Ln 2, Col 9');
				await app.press(KEY.ctrl('z'), '2 selections');
			},
			{ target: 'a.txt' },
		));

	it('cofnięcie pokazuje miejsce zmiany, także daleko poza ekranem', () =>
		withApp(
			{ 'a.txt': lines(200) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press('X', /1 {2}Xwiersz 1 /);
				await app.press(KEY.ctrlEnd, /200 {2}wiersz 200/);
				await app.press(KEY.ctrl('z'), / 1 {2}wiersz 1 /);
				await app.until('Ln 1, Col 1');
			},
			{ target: 'a.txt' },
		));

	it('kopiuje, wycina i wkleja', () =>
		withApp(
			{ 'a.txt': 'raz dwa' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight.repeat(3), '(3 selected)');
				await app.press(KEY.ctrl('c') + KEY.end + KEY.ctrl('v'), 'raz dwaraz');
				await app.press(KEY.ctrlHome + KEY.shiftRight.repeat(4) + KEY.ctrl('x'), /1 {2}dwaraz/);
				await app.press(KEY.paste('jeden\rdwa'), /2 {2}dwadwaraz/, 'wklejenie wielu wierszy');
			},
			{ target: 'a.txt' },
		));

	it('Ctrl+Shift+] i Ctrl+Shift+[ przewijają o stronę', () =>
		withApp(
			{ 'a.txt': lines(200) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.pageDown, () => Number(/Ln (\d+)/.exec(app.status)?.[1]) > 20);
				await app.press(KEY.pageUp, 'Ln 1, Col 1');
				await app.press('\x1b[27;6;125~', () => Number(/Ln (\d+)/.exec(app.status)?.[1]) > 20, 'ten sam skrót w tmux i xterm');
				await app.press('\x1b[27;6;123~', 'Ln 1, Col 1');
			},
			{ target: 'a.txt' },
		));

	it('włącza rozszerzone klawisze tylko w terminalu, który je zna, i je wyłącza', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.until(() => app.output.includes('\x1b[>1u'), 'włączenie protokołu kitty');
				assert.ok(!app.output.includes('\x1b[>4;2m'));
				app.send(KEY.ctrl('q'));
				await app.exited();
				assert.ok(app.output.includes('\x1b[<u'));
			},
			{ target: 'a.txt', knowsKittyKeys: true },
		));

	it('długa seria klawiszy niczego nie gubi ani nie dopisuje', () =>
		withApp(
			{ 'a.txt': lines(900) },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down.repeat(700), 'Ln 701, Col 1');
				assert.match(app.tabs, /a\.txt ×/);
			},
			{ target: 'a.txt' },
		));

	it('przewija w poziomie do kursora i z powrotem', () =>
		withApp(
			{ 'a.txt': `${'x'.repeat(300)}KONIEC\n` },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.end, 'KONIEC');
				assert.ok(app.cursor.x < 100);
				await app.press(KEY.home, () => !app.screen.join('').includes('KONIEC'));
			},
			{ target: 'a.txt' },
		));

	it('komunikaty VS Code z treścią pliku nie trafiają na terminal', () =>
		withApp(
			// Kolorowanie tak długiego ciągu nawiasów przekracza limit czasu, a VS Code wypisuje wtedy początek wiersza.
			{ 'a.md': `\x1b]52;c;c2VrcmV0\x07${'['.repeat(18_000)}\n# naglowek\nzwykly\n` },
			async app => {
				await app.until('zwykly');
				const colorOf = (text: string): number => {
					const y = app.screen.findIndex(line => line.includes(text));
					return app.color(app.screen[y]!.indexOf(text), y).fg;
				};
				// Wiersze są kolorowane po kolei, więc kolor nagłówka pojawia się już po komunikacie o pierwszym.
				await app.until(() => colorOf('naglowek') !== colorOf('zwykly'), 'pokolorowany nagłówek');
				assert.ok(!app.output.includes('\x1b]52'), 'sekwencja z pliku');
				assert.ok(!app.output.includes('Time limit'), 'komunikat VS Code');
			},
			// Zawinięty pierwszy wiersz zająłby cały ekran.
			{ target: 'a.md', settings: { '[markdown]': { 'editor.wordWrap': 'off' } } },
		));

	it('zachowuje BOM i końce linii CRLF', () =>
		withApp(
			{ 'a.txt': '\ufeffraz\r\ndwa\r\n' },
			async (app, { file }) => {
				await app.until('CRLF');
				await app.press(`X${KEY.enter}`, 'Ln 2, Col 1');
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), '\ufeffX\r\nraz\r\ndwa\r\n');
			},
			{ target: 'a.txt' },
		));

	it('tworzy plik, którego nie było', () =>
		withApp(
			{},
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('nowy', /●/);
				await app.press(KEY.ctrl('s'), /×/);
				assert.equal(read(file('katalog/nowy.txt')), 'nowy');
			},
			{ target: 'katalog/nowy.txt' },
		));

	for (const [name, content, message] of [
		['binarnego', Buffer.from([1, 0, 2]), 'The file is binary'],
		['w innym kodowaniu', Buffer.from([0x7a, 0xb3, 0x6f]), 'is not encoded in'],
	] as const) {
		it(`nie otwiera pliku ${name}`, () =>
			withApp(
				{ 'x.dat': content },
				async (app, { file }) => {
					await app.until(message);
					assert.deepEqual(fs.readFileSync(file('x.dat')), content);
				},
				{ target: 'x.dat' },
			));
	}
});
