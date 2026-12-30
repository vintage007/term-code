import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { ALL, editAll, hasNot, OPEN_GIT, shows, text, withRepository } from './gitHarness.js';
import { KEY, MOUSE, type App } from './harness.js';

describe('porównanie obok siebie', { concurrency: 4 }, () => {
	const openChange = async (app: App, name = 'a.txt'): Promise<void> => {
		await app.press(OPEN_GIT, /⌄ .*Changes/);
		await app.press(KEY.enter, `${name} (`);
	};

	/** Pozycja eksploratora; nazwa pliku jest też na pasku tytułu, na karcie i nad porównaniem. */
	const explorerRow = (app: App, name: string): { x: number; y: number } => ({
		x: 10,
		y: app.screen.findIndex(line => new RegExp(`^.{4} +${name} *│`).test(line)),
	});
	/** Wiersze porównania od lewej krawędzi edytora, bez kart i opisu stron. */
	const rows = (app: App): string[] => app.screen.slice(3, -1).map(line => line.slice(34).trimEnd());
	const code = (change: (line: string) => string | undefined = line => line): string =>
		Array.from({ length: 80 }, (_, i) => change(`wiersz ${i + 1};`))
			.filter(line => line !== undefined)
			.map(line => `${line}\n`)
			.join('');

	it('wyrównuje strony pustymi miejscami i zaczyna od pierwszej różnicy', () =>
		withRepository(
			async app => {
				await openChange(app);
				await app.until(/1- raz +│╱+/);
				const [removed, same, added, last] = rows(app);
				assert.match(removed!, /^ +1- raz +│╱+$/);
				assert.match(same!, /^ +2 {2}dwa +│ +1 {2}dwa$/);
				assert.match(added!, /^╱+│ +2\+ dodany$/);
				assert.match(last!, /^ +3 {2}trzy +│ +3 {2}trzy$/);
				assert.match(app.screen[2]!, /Index +│ +Working Tree › a\.txt/);
			},
			{ change: repository => repository.write('a.txt', 'dwa\ndodany\ntrzy\n') },
		));

	it('długie wiersze zaczyna od początku, a w bok obie strony przewijają się razem', () => {
		const line = (name: string): string => `${name} ${'długi '.repeat(20)}KONIEC\n`;
		return withRepository(
			async app => {
				await openChange(app);
				await app.until(/1- stary długi .*│ +1\+ nowy długi/);
				await app.press(KEY.end, /1- .*KONIEC +│ +1\+ .*KONIEC/);
				await app.press(KEY.home, /1- stary długi .*│ +1\+ nowy długi/);
			},
			{
				change: repository => {
					repository.write('a.txt', line('stary'));
					repository.git('commit', '-qam', 'x');
					repository.write('a.txt', line('nowy'));
				},
			},
		);
	});

	it('po prawej można poprawiać i zapisać, a lewa strona jest tylko do odczytu', () =>
		withRepository(
			async (app, repository) => {
				await openChange(app);
				await app.press(KEY.end + '!', /2\+ zmiana!/);
				await app.until('a.txt (Working Tree) ●');
				await app.press(KEY.ctrl('s'), 'a.txt (Working Tree) ×');
				assert.equal(repository.read('a.txt'), 'raz\nzmiana!\ntrzy\n');
				await app.press(KEY.f1 + 'focus other side' + KEY.enter, () => app.cursor.x < 60, 'kursor po lewej');
				await app.press('X', 'Cannot edit in read-only editor');
				assert.doesNotMatch(text(app), /X/);
				await app.press(MOUSE.click(app.find('zmiana!')) + 'Y', 'Yzmiana!');
				// Po przywróceniu poprzedniej treści różnicy już nie ma.
				await app.press(KEY.ctrl('a') + KEY.paste('raz\ndwa\ntrzy\n'), hasNot(app, /[-+] (dwa|Yzmiana)/));
			},
			{ change: editAll },
		));

	it('F7 przechodzi między różnicami, a strony przewijają się razem', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, 'Changes');
				await app.press(KEY.enter, /5- wiersz 5;/);
				await app.press(KEY.f7, 'Change 2 of 3');
				await app.until(/40- wiersz 40; +│╱+/);
				await app.press(KEY.f7, 'Change 3 of 3');
				await app.press(KEY.f7, 'Change 1 of 3', 'za ostatnią jest pierwsza');
				await app.press(KEY.shiftF7, 'Change 3 of 3');
				await app.until(/70 {2}wiersz 70; +│ +69 {2}wiersz 70;/);
				await app.press(MOUSE.wheelUp({ x: 45, y: 10 }).repeat(30), / 1 {2}wiersz 1; +│ +1 {2}wiersz 1;/);
				assert.match(app.status, /Ln 74/, 'kółko nie rusza kursora');
				await app.press(KEY.ctrl('f') + 'wiersz 7', '7 of 10');
				await app.press(KEY.enter, '8 of 10');
			},
			{
				change: repository => {
					repository.write('a.txt', code());
					repository.git('commit', '-qam', 'x');
					repository.write(
						'a.txt',
						code(line => (line === 'wiersz 40;' ? undefined : line.replace(/ (5|75);/, ' nowy $1;'))),
					);
				},
			},
		));

	it('ten sam plik na karcie i w porównaniu ma wspólną treść', () =>
		withRepository(
			async (app, repository) => {
				await openChange(app);
				await app.press('X', 'Xzmiana');
				await app.press(KEY.f1 + 'git open file' + KEY.enter, /▎a\.txt ●/);
				await app.until(/2 {2}Xzmiana/);
				await app.press('Y', 'XYzmiana');
				// Porównanie nadal pokazuje plik, więc zamknięcie karty o nic nie pyta.
				await app.press(KEY.ctrl('w'), /▎a\.txt \(Working Tree\) ●/);
				await app.until(/2\+ XYzmiana/);
				await app.press(KEY.ctrl('w'), 'Do you want to save the changes you made to a.txt?');
				await app.press(KEY.enter, 'Show All Commands');
				assert.equal(repository.read('a.txt'), 'raz\nXYzmiana\ntrzy\n');
			},
			{ change: editAll },
		));

	it('po zmianie nazwy pliku niezapisane zmiany zostają na zwykłej karcie', () =>
		withRepository(
			async (app, _repository, { file }) => {
				await openChange(app);
				await app.press('X', 'Xzmiana');
				await app.press(KEY.showExplorer, 'EXPLORER');
				await app.press(MOUSE.rightClick(explorerRow(app, 'a.txt')), 'Rename...');
				await app.press(MOUSE.click(app.find('Rename...')) + KEY.ctrl('a') + 'inna.txt' + KEY.enter, /inna\.txt ●/);
				await app.until(/2 {2}Xzmiana/);
				assert.doesNotMatch(text(app), /Working Tree/);
				assert.equal(fs.existsSync(file('inna.txt')), true);
			},
			{ change: editAll },
		));

	it('po usunięciu pliku znika też jego porównanie', () =>
		withRepository(
			async app => {
				await openChange(app);
				await app.press(KEY.showExplorer, 'EXPLORER');
				await app.press(MOUSE.rightClick(explorerRow(app, 'a.txt')), 'Delete Permanently');
				await app.press(MOUSE.click(app.find('Delete Permanently')), 'irreversible');
				await app.press(KEY.enter, 'Show All Commands');
			},
			{ change: editAll },
		));

	it('zmiany wybrane do commita porównuje z ostatnim commitem i odświeża', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press('+' + KEY.up.repeat(2) + KEY.enter, 'a.txt (Index) ×');
				await app.until(/HEAD +│ +Index › a\.txt/);
				await app.until(/2- dwa +│ +2\+ zmiana/);
				await app.press('X', 'Cannot edit in read-only editor');
				// Pole opisu obok porównania tylko do odczytu działa normalnie.
				await app.press(OPEN_GIT + KEY.tab + 'opis', 'opis');
				await app.press(KEY.ctrl('z'), hasNot(app, 'opis'));
				repository.write('a.txt', 'raz\nz terminala\ntrzy\n');
				repository.git('add', 'a.txt');
				await app.until(/2- dwa +│ +2\+ z terminala/);
				repository.git('commit', '-q', '-m', 'x');
				await app.until(/2 {2}z terminala +│ +2 {2}z terminala/);
			},
			{ change: editAll },
		));

	it('pokazuje usunięty plik i plik o zmienionej nazwie', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ['⌄ Staged Changes 1', 'nowa.txt R', '⌄ Changes 1', 'b.txt D']), 'lista zmian');
				await app.press(' ', /HEAD › a\.txt +│ +Index › nowa\.txt/);
				await app.press(KEY.down.repeat(2) + ' ', 'b.txt (Deleted)');
				await app.until(/1- drugi +│╱+/);
			},
			{
				change: ({ git }) => {
					git('mv', 'a.txt', 'nowa.txt');
					fs.rmSync(path.join(git('rev-parse', '--show-toplevel').trim(), 'b.txt'));
				},
			},
		));

	it('mówi, że pliku binarnego nie pokaże', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, 'obraz.bin');
				await app.press(KEY.enter, 'The file is binary');
				assert.match(app.tabs, /SOURCE CONTROL +⎇ main │ *$/);
			},
			{
				change: repository => {
					repository.write('obraz.bin', Buffer.from([1, 0, 2]));
					repository.git('add', '-A');
					repository.git('commit', '-q', '-m', 'x');
					repository.write('obraz.bin', Buffer.from([1, 0, 3]));
				},
			},
		));
});
