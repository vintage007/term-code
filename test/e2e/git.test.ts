import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { createScript } from '../gitRepository.js';
import { ALL, editAll, files, hasNot, OPEN_GIT, shows, stopsDrawing, text, withRepository } from './gitHarness.js';
import { KEY, MOUSE, withApp } from './harness.js';

describe('Git', { concurrency: 4 }, () => {
	it('pyta o zaufanie, zanim uruchomi Gita, i pamięta zgodę', async () => {
		const trap = createScript('pulapka', 'touch "$0.uruchomiono"'),
			wasRun = (): boolean => fs.existsSync(`${trap.file}.uruchomiono`);
		await withRepository(
			async (app, _repository, fixture) => {
				await app.until('a.txt');
				await app.press(OPEN_GIT, 'Do you trust');
				assert.equal(wasRun(), false);
				await app.press(KEY.enter, shows(app, ALL), 'lista zmian');
				assert.equal(wasRun(), true, 'po zgodzie Git uruchamia program z ustawień repozytorium');
				const list = JSON.parse(fs.readFileSync(path.join(fixture.data, 'trusted-folders.json'), 'utf8')) as { folders: string[] };
				assert.deepEqual(list.folders, [fixture.work]);
				await app.press('+', 'Staged Changes', 'po zgodzie fokus jest na liście');
			},
			{
				isTrusted: false,
				change: repository => {
					editAll(repository);
					repository.git('config', 'core.fsmonitor', trap.file);
				},
			},
		).finally(trap.remove);
	});

	it('mówi, że katalog nie ma repozytorium', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(OPEN_GIT, "doesn't have a Git");
		}));

	it('plusem wybiera kolejne pliki do commita, a minusem je wycofuje', () =>
		withRepository(
			async (app, repository) => {
				await app.until('a.txt');
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				assert.match(app.tabs, /⎇ main/);
				// Bez czekania między klawiszami: drugi plus dotyczy już następnego pliku.
				await app.press('++', shows(app, ['⌄ Staged Changes 2', 'a.txt M', 'b.txt M', '⌄ Changes 1', 'nowy.txt U']), 'dwa pliki wybrane');
				assert.deepEqual(repository.status(), ['M  a.txt', 'M  b.txt', '?? nowy.txt']);
				await app.press(
					KEY.up.repeat(2) + '-',
					shows(app, ['⌄ Staged Changes 1', 'a.txt M', '⌄ Changes 2', 'b.txt M', 'nowy.txt U']),
					'jeden wycofany',
				);
				// Na nagłówku działanie dotyczy całej grupy.
				await app.press(KEY.down + '=', shows(app, ['⌄ Staged Changes 3', 'a.txt M', 'b.txt M', 'nowy.txt A']), 'cała grupa');
			},
			{ change: editAll },
		));

	it('odrzuca zmiany dopiero po potwierdzeniu', () =>
		withRepository(
			async (app, repository, { file }) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.backspace, "discard changes in 'a.txt'?");
				await app.press(KEY.escape, hasNot(app, 'discard changes'));
				assert.equal(repository.read('a.txt'), 'raz\nzmiana\ntrzy\n');
				await app.press(KEY.delete, "discard changes in 'a.txt'?");
				await app.press(KEY.enter, shows(app, ['⌄ Changes 2', 'b.txt M', 'nowy.txt U']), 'zmiany odrzucone');
				assert.equal(repository.read('a.txt'), files['a.txt']);
				await app.press(KEY.left + KEY.backspace, 'DELETE the following untracked');
				await app.press(KEY.enter, shows(app, ['⌄ Changes 1', 'nowy.txt U']), 'nowy plik został');
				await app.press(KEY.down + KEY.backspace, 'FOREVER LOST');
				await app.press(KEY.enter, () => !fs.existsSync(file('nowy.txt')), 'plik usunięty');
				assert.deepEqual(repository.status(), []);
			},
			{ change: editAll },
		));

	it('zatwierdza zmiany z opisem w kilku wierszach', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press('+', 'Staged Changes');
				// Tab z listy prowadzi do opisu, a z niego do przycisku.
				await app.press(KEY.tab + 'Poprawka +-' + KEY.enter + KEY.enter + 'Drugi akapit', 'Drugi akapit');
				await app.press(KEY.tab, '[✓ Commit]');
				await app.press(KEY.enter, 'Committed: Poprawka');
				assert.equal(repository.git('log', '-1', '--format=%B').trim(), 'Poprawka +-\n\nDrugi akapit');
				await app.until(shows(app, ['⌄ Changes 2', 'b.txt M', 'nowy.txt U']), 'zostały niewybrane');
				await app.until('Message (');
			},
			{ change: editAll },
		));

	it('bez wybranych zmian pyta o wszystkie, a bez opisu o niego prosi', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.shiftTab + KEY.enter, 'Would you like to stage all');
				await app.press(KEY.enter, 'Please provide a commit');
				assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
				await app.press('Wszystko', hasNot(app, 'Please provide'));
				await app.press('\x1b[13;5u', 'Would you like to stage all', 'Ctrl+Enter w opisie zatwierdza');
				await app.press(KEY.enter, 'Committed: Wszystko');
				assert.deepEqual(repository.status(), []);
				await app.press(KEY.f1 + 'git commit staged' + KEY.enter, 'There are no changes to commit.');
			},
			{ change: editAll },
		));

	it('pokazuje, dlaczego commit się nie udał, i zostawia opis', async () => {
		const hook = createScript('pre-commit', 'echo "Najpierw popraw testy" >&2; exit 1');
		await withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.f1 + 'git commit all' + KEY.enter, 'Please provide a commit');
				await app.press('Opis' + KEY.f1 + 'git commit all' + KEY.enter, 'Najpierw popraw testy');
				assert.match(text(app), /Opis/);
			},
			{
				change: repository => {
					editAll(repository);
					repository.git('config', 'core.hooksPath', hook.folder);
				},
			},
		).finally(hook.remove);
	});

	it('przed commitem pyta o niezapisane pliki', () =>
		withRepository(async (app, repository) => {
			await app.until('a.txt');
			await app.press(KEY.ctrl('p') + 'a.txt', /a\.txt +(file|recently)/);
			await app.press(KEY.enter, /1 {2}raz/);
			await app.press('X', 'Xraz');
			await app.press(OPEN_GIT, 'Message (');
			await app.press('Opis', 'Opis');
			await app.press(KEY.f1 + 'git commit all' + KEY.enter, 'has unsaved changes');
			await app.press(KEY.enter, 'Committed: Opis');
			assert.equal(repository.git('show', 'HEAD:a.txt'), 'Xraz\ndwa\ntrzy\n');
		}));

	it('widzi zmiany zrobione poza programem, a bez nich niczego nie rysuje', () =>
		withRepository(async (app, repository) => {
			await app.press(OPEN_GIT, 'Message (');
			await app.press('Opis' + KEY.enter + 'w dwóch wierszach', 'w dwóch');
			await stopsDrawing(app);
			repository.write('src/c.txt', 'z terminala\n');
			await app.until(shows(app, ['⌄ Changes 1', 'c.txt src M']), 'zmiana z zewnątrz');
			repository.git('add', '-A');
			await app.until(shows(app, ['⌄ Staged Changes 1', 'c.txt src M']), 'wybrana z zewnątrz');
		}));

	it('plik w konflikcie otwiera do poprawienia i pyta, zanim go wybierze', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ['⌄ Merge Changes 1', 'a.txt !']), 'lista konfliktów');
				await app.press(KEY.enter, /<<<<<<< HEAD/);
				await app.press(OPEN_GIT + '+', "stage 'a.txt' with merge");
				await app.press(KEY.escape, hasNot(app, 'with merge'));
				repository.write('a.txt', 'razem\n');
				await app.press('+', shows(app, ['⌄ Staged Changes 1', 'a.txt M']), 'rozwiązany konflikt nie wymaga pytania');
				await app.press(KEY.tab + 'Scalenie' + KEY.tab + KEY.enter, 'Committed: Scalenie');
				assert.equal(repository.git('log', '-1', '--format=%P').trim().split(' ').length, 2);
			},
			{
				change: repository => {
					repository.git('checkout', '-q', '-b', 'inna');
					repository.write('a.txt', 'z gałęzi\n');
					repository.git('commit', '-qam', 'inna');
					repository.git('checkout', '-q', 'main');
					repository.write('a.txt', 'z main\n');
					repository.git('commit', '-qam', 'main');
					assert.throws(() => repository.git('merge', 'inna'));
				},
			},
		));

	it('znaki sterujące w nazwie pliku i gałęzi nie trafiają do terminala', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, /zły.*U/);
				await app.press(KEY.enter, /zły.*×/);
				assert.ok(!app.output.includes('\x1b]0;tytuł'));
			},
			{ change: repository => repository.write('zły\x1b]0;tytuł\x07.txt', 'x') },
		));

	it('mieści się w oknie 80×24', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.enter, /2- dwa +│ +2\+ zmiana/);
				assert.ok(app.screen.every(line => line.length <= 80));
			},
			{ change: editAll, cols: 80, rows: 24 },
		));

	describe('mysz', () => {
		it('kliknięcie pokazuje zmiany, a znaki w wierszu wybierają i odrzucają', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
					await app.press(MOUSE.click(app.find('b.txt')), 'b.txt (Working Tree) ×');
					const row = app.screen.findIndex(line => /^.{4} {3}b\.txt.*\+ M/.test(line));
					await app.press(MOUSE.click({ x: app.screen[row]!.indexOf('+ M'), y: row }), 'Staged Changes');
					assert.deepEqual(repository.status(), [' M a.txt', 'M  b.txt', '?? nowy.txt']);
					const header = app.screen.findIndex(line => /⌄ Changes/.test(line));
					await app.press(MOUSE.click({ x: app.screen[header]!.indexOf('↶'), y: header }), 'DELETE the following');
					await app.press(KEY.escape, hasNot(app, 'DELETE'));
					await app.press(MOUSE.click(app.find('⌄ Changes')), '› Changes');
				},
				{ change: editAll },
			));

		it('prawy przycisk otwiera menu zmiany', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
					await app.press(MOUSE.rightClick(app.find('b.txt')), 'Discard Changes');
					assert.doesNotMatch(text(app), /Unstage/);
					await app.press(MOUSE.click(app.find('Stage Changes')), 'Staged Changes');
					assert.deepEqual(repository.status(), [' M a.txt', 'M  b.txt', '?? nowy.txt']);
				},
				{ change: editAll },
			));
	});
});
