import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { KEY, withApp } from './harness.js';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const TEXT = 'Kot i kot\nkotek\npies\nKOT\n';
const target = { target: 'a.txt' };

describe('szukanie w pliku', { concurrency: 4 }, () => {
	it('szuka w trakcie pisania i przechodzi między trafieniami', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				// Bez czekania: litery wpisane zaraz po Ctrl+F nie mogą trafić do pliku.
				await app.press(KEY.ctrlEnd + KEY.ctrl('f') + 'kot', '1 of 4');
				assert.match(app.status, /Ln 1, Col 4 \(3 selected\)/);
				await app.press(KEY.enter, '2 of 4');
				await app.press(KEY.f3, '3 of 4');
				await app.press(KEY.shiftF3 + KEY.shiftF3 + KEY.shiftF3, '4 of 4', 'przed pierwszym jest ostatnie');
				await app.press(KEY.escape, () => !app.screen.join('').includes(' of 4'), 'Escape zamyka');
				await app.press('X', 'Ln 4, Col 2', 'pisanie zastępuje znaleziony tekst');
				assert.match(app.screen.join('\n'), /4 {2}X +\n/);
			},
			target,
		));

	it('wyróżnia trafienia, a bieżące inaczej niż pozostałe', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				const plain = app.color(12, 6).bg;
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				// Okno szukania zajmuje wiersz nad treścią, więc plik zaczyna się w czwartym.
				const [current, other] = [app.color(11, 4).bg, app.color(17, 4).bg];
				assert.notEqual(current, other);
				assert.notEqual(other, plain);
				await app.press('x', 'No results');
				await app.until(() => app.color(17, 4).bg === plain, 'bez trafień nie ma wyróżnień');
			},
			target,
		));

	it('opcje włącza skrót albo Tab i spacja', () =>
		withApp(
			{ 'a.txt': TEXT },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				await app.press(KEY.alt('c'), '? of 2', 'Alt+C rozróżnia wielkość liter, a zaznaczone „Kot” przestaje pasować');
				await app.press(KEY.alt('w'), '? of 1', 'Alt+W szuka całych słów');
				await app.press(KEY.alt('c') + KEY.alt('w'), /\d of 4/);
				await app.press(KEY.tab + ' ', '? of 2', 'pierwszy Tab prowadzi do wielkości liter');
				await app.press('x', () => app.screen.join('').includes('? of 2'), 'litery na przycisku nic nie zmieniają');
				await app.press(KEY.enter + KEY.shiftTab + KEY.ctrl('a') + '^k.t$', 'No results');
				await app.press(KEY.alt('r'), '? of 1', 'Alt+R włącza wyrażenia regularne');
				await app.press(KEY.enter, 'Ln 4, Col 4 (3 selected)');
				assert.equal(read(file('a.txt')), TEXT);
			},
			target,
		));

	it('zamienia jedno trafienie i wszystkie', () =>
		withApp(
			{ 'a.txt': TEXT },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot' + KEY.ctrl('h') + 'lis', '1 of 4');
				await app.press(KEY.enter, /lis i kot/);
				await app.until('of 3');
				// Tab kolejno: wielkość liter, słowa, wyrażenia, zakres, zachowanie wielkości, „All”.
				await app.press(KEY.tab.repeat(6) + KEY.enter, 'lisek');
				await app.press(KEY.escape, () => !app.screen.join('').includes('No results'));
				await app.press(KEY.ctrl('s'), /a\.txt ×/);
				assert.equal(read(file('a.txt')), 'lis i lis\nlisek\npies\nlis\n');
				await app.press(KEY.ctrl('z'), 'kotek', 'zamiana wszystkich to jeden krok cofania');
				assert.match(app.screen.join('\n'), /lis i kot/);
			},
			target,
		));

	it('zaczyna od zaznaczenia, a skróty edycji działają w polu', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.down.repeat(2) + KEY.ctrl('f'), /pies +Aa.*1 of 1/, 'słowo pod kursorem');
				await app.press(KEY.ctrl('c') + KEY.end + KEY.ctrl('v'), /piespies +Aa.*No results/, 'kopiowanie i wklejanie w polu');
				await app.press(KEY.ctrl('z') + KEY.home + KEY.backspace, /pies +Aa.*1 of 1/);
				assert.match(app.tabs, /a\.txt ×/, 'plik bez zmian');
			},
			target,
		));

	it('przechodzi z tekstem na następną kartę', () =>
		withApp({ 'a.txt': TEXT, 'b.txt': 'kot\n' }, async app => {
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, '4  KOT');
			await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
			await app.press('\x1b1', /[1?] of 1/, 'okno zostaje, liczy trafienia w nowym pliku');
			await app.press(KEY.ctrl('w'), /[1?] of 4/, 'po zamknięciu karty też');
			await app.press(KEY.ctrl('w'), 'Show All Commands');
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			assert.doesNotMatch(app.screen.join(''), / of 1 /);
		}));

	it('przewija do trafienia i liczy bardzo wiele trafień', () =>
		withApp(
			{ 'a.txt': 'x\n'.repeat(25_000) + 'koniec' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'koniec', /25001 {2}koniec/);
				await app.press(KEY.ctrl('a') + 'x', '19999+');
			},
			target,
		));

	it('skacze do trafienia o podanym numerze', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 4');
				await app.press(KEY.f1 + 'go to match' + KEY.enter, 'between 1 and 4');
				await app.press('9', 'Please type a number between 1 and 4');
				await app.press(KEY.backspace + '3' + KEY.enter, '3 of 4');
				assert.match(app.status, /Ln 2, Col 4/);
			},
			target,
		));

	it('skrót opcji przy zamkniętym oknie mówi, co jest włączone', () =>
		withApp(
			{ 'a.txt': TEXT },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.alt('c'), 'Find options: Match Case');
				await app.press(KEY.ctrl('f') + 'kot', '1 of 2', 'opcja działa po otwarciu okna');
			},
			target,
		));

	it('Ctrl+F z palety w eksploratorze przenosi fokus do edytora', () =>
		withApp({ 'a.txt': TEXT }, async app => {
			await app.press(KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.f6 + KEY.f1 + 'actions.find' + KEY.enter + 'pies', '1 of 1');
		}));
});
