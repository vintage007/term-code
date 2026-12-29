import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { App, createFixture, KEY, withApp } from './harness.js';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const touchLater = (file: string, content: string): void => {
	fs.writeFileSync(file, content);
	fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
};

describe('okno', { concurrency: 4 }, () => {
	it('pyta o niezapisane zmiany przy wyjściu', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('q'), 'Do you want to save the changes you made to a.txt?');
				await app.press(KEY.escape, () => !app.screen.join('').includes('Do you want to save'), 'Escape anuluje');
				await app.press(KEY.ctrl('q'), '[Save]');
				await app.press(KEY.right, "[Don't Save]");
				app.send(KEY.enter);
				await app.exited();
				assert.equal(app.exitCode, 0);
				assert.equal(read(file('a.txt')), 'raz');
			},
			{ target: 'a.txt' },
		));

	it('zapisuje przy wyjściu i zostawia terminal oraz system w porządku', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file, root }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('q'), '[Save]');
				app.send(KEY.enter);
				await app.exited();
				assert.equal(read(file('a.txt')), 'Xraz');
				assert.ok(app.isRestored);
				assert.deepEqual(fs.readdirSync(path.join(root, 'r')), [], 'prywatny katalog znika');
				assert.doesNotMatch(execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }), new RegExp(root), 'serwer się zakończył');
			},
			{ target: 'a.txt' },
		));

	it('nie nadpisuje cudzych zmian bez pytania', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X', /●/);
				touchLater(file('a.txt'), 'cudze');
				await app.press(KEY.ctrl('s'), 'The content of the file is newer');
				assert.equal(read(file('a.txt')), 'cudze');
				await app.press(KEY.right + KEY.enter, /1 {2}cudze/, 'Revert wczytuje wersję z dysku');
				await app.press('Y', /●/);
				touchLater(file('a.txt'), 'znowu cudze');
				await app.press(KEY.ctrl('s'), '[Overwrite]');
				await app.press(KEY.enter, /×/);
				assert.match(read(file('a.txt')), /Y/);
			},
			{ target: 'a.txt' },
		));

	it('zauważa zmiany na dysku', () =>
		withApp({ 'a.txt': 'raz' }, async (app, { file }) => {
			await app.press(KEY.enter, 'Ln 1, Col 1', 'klawisz sprzed wczytania katalogu nie ginie');
			// Obserwowanie plików w macOS zaczyna działać z opóźnieniem.
			await new Promise(resolve => setTimeout(resolve, 300));
			fs.writeFileSync(file('nowy.txt'), '');
			await app.until('nowy.txt', 'nowy plik w eksploratorze');
			touchLater(file('a.txt'), 'zmienione');
			await app.until('zmienione', 'nowa treść w edytorze');
			fs.rmSync(file('nowy.txt'));
			await app.until(() => !app.screen.join('').includes('nowy.txt'), 'usunięty plik znika');
		}));

	it('przełącza i zamyka karty', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.until('b.txt');
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press(KEY.f6 + KEY.down + KEY.enter, /1 {2}BBB/);
			await app.press('\x1d', /1 {2}AAA/, 'Ctrl+] następna karta');
			await app.press('\x1b2', /1 {2}BBB/, 'Alt+2 druga karta');
			await app.press(KEY.ctrl('w'), /1 {2}AAA/, 'po zamknięciu wraca poprzednia');
			await app.press(KEY.ctrl('b'), () => !app.screen[0]!.includes('EXPLORER'), 'Ctrl+B ukrywa pasek boczny');
		}));

	it('Ctrl+] i Ctrl+[ przechodzą po kartach w pętli i nie zmieniają pliku', () =>
		withApp({ 'a.txt': '\tAAA', 'b.txt': '\tBBB', 'c.txt': '\tCCC' }, async app => {
			await app.until('c.txt');
			await app.press(' ' + KEY.down + ' ' + KEY.down + KEY.enter, 'CCC');
			await app.press(KEY.nextTab, 'AAA', 'z ostatniej na pierwszą');
			await app.press(KEY.previousTab, 'CCC', 'z pierwszej na ostatnią');
			await app.press(KEY.previousTab, 'BBB');
			await app.press('\x1b[27;5;91~', 'AAA', 'ten sam skrót w tmux i xterm');
			await app.press('\x1b[5;5~', 'CCC', 'Ctrl+PageUp robi to samo');
			assert.doesNotMatch(app.screen[0]!, /●/);
		}));

	it('Ctrl+K S zapisuje wszystko i nie dopisuje litery', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async (app, { file }) => {
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press('X' + KEY.ctrl('p') + 'b.txt' + KEY.enter, /1 {2}BBB/);
			await app.press('Y', /a\.txt ● .b\.txt ●/);
			await app.press(KEY.ctrl('k') + 's', /a\.txt × .b\.txt ×/);
			assert.equal(read(file('a.txt')), 'XAAA');
			assert.equal(read(file('b.txt')), 'YBBB');
		}));

	it('po nieznanym drugim klawiszu mówi o tym, a pisanie działa dalej', () =>
		withApp(
			{ 'a.txt': 'AAA' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('k') + 'q', 'The key combination (Ctrl+K, Q) is not a command.');
				await app.press(KEY.ctrl('k') + 'ś', '(Ctrl+K, ś) is not a command', 'także znak spoza układu US');
				await app.press(KEY.ctrl('k') + 'qXY', /1 {2}XYAAA/, 'ginie tylko drugi klawisz skrótu');
			},
			{ target: 'a.txt' },
		));

	it('spacja w eksploratorze pokazuje pliki bez opuszczania listy', () =>
		withApp({ 'k/x.txt': '', 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.until('b.txt');
			await app.press(' ', 'x.txt', 'rozwija katalog');
			await app.press(' ', () => !app.screen.join('').includes('x.txt'), 'zwija katalog');
			// Bez czekania: druga spacja dotyczy następnego pliku, choć pierwszy jeszcze się wczytuje.
			await app.press(KEY.down + ' ' + KEY.down + ' ', /1 {2}BBB/);
			assert.match(app.screen[0]!, /a\.txt × .b\.txt ×/);
			await app.press(KEY.up + KEY.enter + 'X', /1 {2}XAAA/, 'dopiero Enter przenosi do pliku');
		}));

	it('Ctrl+Shift+E przechodzi do eksploratora i z powrotem, a Ctrl+0 i Ctrl+1 w wybraną stronę', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press(KEY.showExplorer + KEY.down + KEY.enter, /1 {2}BBB/);
			await app.press(KEY.showExplorer + KEY.showExplorer + 'X', /1 {2}XBBB/, 'drugie naciśnięcie wraca');
			await app.press(KEY.ctrlDigit(0) + KEY.ctrlDigit(0) + KEY.up + KEY.enter, /1 {2}AAA/, 'Ctrl+0 nie przełącza');
			await app.press(KEY.ctrlDigit(0) + KEY.ctrlDigit(1) + 'Y', /1 {2}YAAA/);
			await app.press(KEY.ctrl('b'), () => !app.screen[0]!.includes('EXPLORER'));
			await app.press(KEY.ctrlDigit(0), 'EXPLORER', 'Ctrl+0 pokazuje ukryty pasek');
		}));

	it('pokazuje znaki sterujące, zamiast je wykonać', () =>
		withApp({ 'zly\x1b[2J.txt': 'przed\x1b[2J\x1b]52;c;eA==\x07po' }, async app => {
			await app.until('zly␛[2J.txt');
			await app.press(KEY.enter, 'przed␛[2J␛]52;c;eA==␇po');
			assert.match(app.screen[0]!, /EXPLORER/);
		}));

	it('złożone emoji nie psują układu', () =>
		withApp({ 'a.txt': 'a👩‍💻b 🇵🇱 世界\ndrugi\n' }, async app => {
			await app.press(KEY.enter, 'drugi');
			for (const line of app.screen.slice(0, 20)) {
				assert.equal(line[33], '│', line);
			}
		}));

	it('dopasowuje się do rozmiaru okna', () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			await app.press(KEY.enter, 'Ln 1, Col 1');
			app.resize(80, 24);
			await app.until(() => app.status.includes('Ln 1, Col 1') && app.screen.length === 24);
			app.resize(20, 5);
			await app.until('Terminal too small');
			app.resize(140, 45);
			await app.until(() => app.screen[44]!.includes('Ln 1, Col 1'));
		}));

	it('mówi, dlaczego nie zapisał pliku', { skip: process.getuid?.() === 0 }, () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				fs.chmodSync(file('a.txt'), 0o444);
				await app.press('X' + KEY.ctrl('s'), "Failed to save 'a.txt'");
				await app.press(KEY.escape, () => !app.screen.join('').includes('Failed to save'));
				assert.match(app.screen[0]!, /●/, 'zmiany zostają w edytorze');
			},
			{ target: 'a.txt' },
		),
	);

	for (const [name, signal, code, isServerSignalled] of [
		['po zerwaniu połączenia', 'SIGHUP', 129, true],
		['przy zamykaniu systemu', 'SIGTERM', 143, true],
		['po zakończeniu z zewnątrz', 'SIGTERM', 143, false],
	] as const) {
		it(`${name} zachowuje niezapisane zmiany`, async () => {
			const fixture = createFixture({ 'a.txt': 'raz' });
			const first = new App(fixture, 'a.txt');
			try {
				await first.until('Ln 1, Col 1');
				await first.press('ważne ', /●/);
				if (isServerSignalled) {
					process.kill(first.serverPid, signal);
				}
				first.kill(signal);
				await first.exited();
				assert.equal(first.exitCode, code);
				assert.ok(first.isRestored);
				assert.equal(read(fixture.file('a.txt')), 'raz');
				const second = new App(fixture, 'a.txt');
				await second.until('Unsaved content of');
				const shown = path.join(fixture.data, 'recovery/shown');
				const [entry] = fs.readdirSync(shown);
				assert.equal(read(path.join(shown, entry!, 'content')), 'ważne raz');
				second.send(KEY.ctrl('q'));
				await second.exited();
			} finally {
				fixture.remove();
			}
		});
	}

	it('działa bez kolorów, a zaznaczenie nadal widać', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight, '(1 selected)');
			},
			{ target: 'a.txt', env: { NO_COLOR: '1' } },
		));
});
