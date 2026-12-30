import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import type { TestRepository } from '../gitRepository.js';
import {
	addRemote,
	ALL,
	commit,
	current,
	editAll,
	hasNot,
	OPEN_GIT,
	pushFromElsewhere,
	run,
	shows,
	stopsDrawing,
	text,
	withRepository,
} from './gitHarness.js';
import { KEY, MOUSE, type App } from './harness.js';

/** Od pierwszej pozycji menu. */
const MENU = ['Commit & Push', 'Commit (Amend)', 'Create New Branch & Commit', 'Commit & Force Push', 'Amend & Force Push'];
const isDim = (app: App, item: string): boolean => {
	const { x, y } = app.find(item);
	return app.isDim(x, y);
};
const enabledItems = (app: App): string[] => MENU.filter(item => !isDim(app, item));
const subjects = (repository: TestRepository, ...args: string[]): string[] =>
	repository
		.git(...args, 'log', '--format=%s')
		.trim()
		.split('\n');
const ASKS_TO_STAGE = 'stage all your changes and add';
/** Z listy zmian przechodzi do opisu, a po jego wpisaniu do przycisku i otwiera menu. */
const describeAndOpenMenu = (message: string): string => KEY.tab + message + KEY.tab + KEY.right;

describe('lista przy przycisku „Commit”', { concurrency: 4 }, () => {
	it('otwiera ją strzałka na przycisku i kliknięcie, a bez serwera wysyłanie jest wyszarzone', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.shiftTab, '[✓ Commit]');
				await app.press(KEY.right, 'Amend & Force Push');
				assert.deepEqual(enabledItems(app), ['Commit (Amend)', 'Create New Branch & Commit']);
				await app.press(KEY.escape, hasNot(app, 'Amend & Force Push'));
				assert.match(text(app), /\[✓ Commit\]/, 'fokus wraca na przycisk');
				await app.press(MOUSE.click(app.find('│ ⌄ ', 2)), 'Amend & Force Push');
				await app.press(MOUSE.click(app.find('Commit (Amend)')), 'There are no staged changes');
				assert.deepEqual(subjects(repository), ['Początek']);
			},
			{ change: editAll },
		));

	it('zatwierdza i od razu wysyła', () =>
		withRepository(async (app, repository, fixture) => {
			const remote = addRemote(repository, fixture);
			editAll(repository);
			await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
			await app.press('+', 'Staged Changes');
			await app.press(describeAndOpenMenu('Poprawka'), 'Amend & Force Push');
			assert.deepEqual(enabledItems(app), MENU);
			await app.press(KEY.enter, 'Pushed to origin/main');
			assert.deepEqual(subjects(repository, '-C', remote), ['Poprawka', 'Początek']);
			await app.until(shows(app, ['⌄ Changes 2', 'b.txt M', 'nowy.txt U']), 'niewybrane zostały');
			await app.until('Message (');
		}));

	it('gdy commit nie powstał, niczego nie wysyła, a gdy nie ma czego wysłać, nie robi commita', () =>
		withRepository(async (app, repository, fixture) => {
			const remote = addRemote(repository, fixture);
			commit(repository, 'c.txt', 'c\n', 'niewysłany');
			repository.write('a.txt', 'a\n');
			await app.press(OPEN_GIT, shows(app, ['⌄ Changes 1', 'a.txt M']), 'lista zmian');
			await app.press(KEY.shiftTab + KEY.right + KEY.enter, 'There are no staged changes');
			await app.press(KEY.escape, hasNot(app, 'There are no staged changes'));
			await stopsDrawing(app);
			assert.deepEqual(subjects(repository, '-C', remote), ['Początek']);
			// Gałąź znika już po otwarciu menu.
			await app.press(KEY.right, 'Amend & Force Push');
			repository.git('checkout', '-q', '--detach');
			await app.press(KEY.enter, 'Please check out a branch');
			assert.deepEqual(subjects(repository), ['niewysłany', 'Początek']);
		}));

	it('w palecie „git push” to nadal samo wysłanie', () =>
		withRepository(async (app, repository, fixture) => {
			const remote = addRemote(repository, fixture);
			commit(repository, 'n.txt', 'n\n', 'zatwierdzony');
			repository.write('a.txt', 'a\n');
			await app.until(() => app.status.includes('1↑'), 'commit do wysłania');
			await app.press(run('git push'), 'Pushed to origin/main');
			assert.deepEqual(subjects(repository, '-C', remote), ['zatwierdzony', 'Początek']);
			assert.deepEqual(repository.status(), [' M a.txt']);
		}));

	it('nową gałąź tworzy dopiero, gdy jest co i z jakim opisem zatwierdzić', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press('+', 'Staged Changes');
				await app.press(KEY.shiftTab + KEY.right + KEY.down + KEY.enter, 'Please provide a commit');
				await app.press('Praca' + KEY.tab + KEY.right, 'Create New Branch & Commit');
				await app.press(KEY.down + KEY.enter, 'Please provide a new branch name');
				await app.press(KEY.escape, hasNot(app, 'new branch name'));
				assert.equal(current(repository), 'main');
				assert.match(text(app), /Praca/, 'opis został');
				await app.press(KEY.right + KEY.down + KEY.enter, 'Please provide a new branch name');
				await app.press('nowa praca' + KEY.enter, 'Committed: Praca');
				assert.equal(current(repository), 'nowa-praca');
				assert.deepEqual(subjects(repository), ['Praca', 'Początek']);
				assert.equal(repository.git('log', '-1', '--format=%s', 'main').trim(), 'Początek');
				assert.deepEqual(repository.status(), [' M b.txt', '?? nowy.txt']);
			},
			{ change: editAll },
		));

	describe('poprawianie ostatniego commita', () => {
		it('dołącza wybrane zmiany, a pusty opis zostawia dotychczasowy', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
					await app.press('+', 'Staged Changes');
					await app.press(KEY.shiftTab + KEY.right, 'Commit (Amend)');
					await app.press(KEY.enter, 'Amended the last commit');
					assert.deepEqual(subjects(repository), ['Początek']);
					assert.equal(repository.git('show', 'HEAD:a.txt'), 'raz\nzmiana\ntrzy\n');
					assert.deepEqual(repository.status(), [' M b.txt', '?? nowy.txt']);
				},
				{ change: editAll },
			));

		it('o niewybrane zmiany pyta i pozwala zmienić sam opis', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
					await app.press(run('git commit (amend)'), ASKS_TO_STAGE);
					assert.doesNotMatch(text(app), /Change Message Only/, 'bez opisu nie ma czego zmieniać');
					await app.press(KEY.escape, hasNot(app, ASKS_TO_STAGE));
					await app.press(describeAndOpenMenu('Nowy opis') + KEY.enter, 'Change Message Only');
					await app.press(KEY.tab + KEY.enter, 'Amended: Nowy opis');
					assert.deepEqual(subjects(repository), ['Nowy opis']);
					assert.equal(repository.status().length, 3);
					await app.press(run('git commit (amend)'), ASKS_TO_STAGE);
					await app.press(KEY.enter, 'Amended the last commit');
					assert.deepEqual([subjects(repository), repository.status()], [['Nowy opis'], []]);
				},
				{ change: editAll },
			));

		it('działa zaraz po commicie, gdy przycisk służy już do wysyłania, a bez zmian prosi o opis', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				commit(repository, 'n.txt', 'n\n', 'z błędem');
				await app.press(OPEN_GIT, /Sync Changes 0↓ 1↑ +│ ⌄ /);
				await app.press(KEY.tab, '[↻ Sync Changes');
				await app.press(KEY.right, 'Commit (Amend)');
				assert.deepEqual(enabledItems(app), ['Commit (Amend)', 'Amend & Force Push']);
				await app.press(KEY.enter, 'Please provide a commit');
				await app.press('bez błędu' + run('git commit (amend)'), 'Amended: bez błędu');
				assert.deepEqual(subjects(repository), ['bez błędu', 'Początek']);
			}));
	});

	describe('zastępowanie gałęzi na serwerze', () => {
		it('pyta o zgodę, zanim poprawi i wyśle commit', () =>
			withRepository(async (app, repository, fixture) => {
				const remote = addRemote(repository, fixture);
				commit(repository, 'n.txt', 'n\n', 'z błędem');
				repository.git('push', '-q');
				const pushed = repository.git('rev-parse', 'HEAD');
				repository.write('n.txt', 'poprawione\n');
				repository.git('add', '-A');
				await app.press(OPEN_GIT, 'Staged Changes');
				await app.press(describeAndOpenMenu('bez błędu') + KEY.end + KEY.enter, 'force push your changes to "origin/main"');
				await app.press(KEY.escape, hasNot(app, 'force push your changes'));
				assert.equal(repository.git('rev-parse', 'HEAD'), pushed, 'bez zgody nie poprawia nawet commita');
				await app.press(KEY.right + KEY.end + KEY.enter, 'force push your changes to "origin/main"');
				await app.press(KEY.enter, 'Pushed to origin/main');
				assert.deepEqual(subjects(repository, '-C', remote), ['bez błędu', 'Początek']);
				assert.equal(repository.git('-C', remote, 'show', 'main:n.txt'), 'poprawione\n');
			}));

		it('cudzych commitów nie kasuje, a nowej gałęzi na serwerze nie ma czym zastąpić', () =>
			withRepository(async (app, repository, fixture) => {
				const remote = addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'z.txt', 'z\n');
				repository.git('fetch', '-q');
				repository.write('a.txt', 'moje\n');
				repository.git('add', '-A');
				await app.press(OPEN_GIT, 'Staged Changes');
				await app.press(describeAndOpenMenu('Moje'), 'Amend & Force Push');
				await app.press(MOUSE.click(app.find('Commit & Force Push')), 'force push your changes');
				await app.press(KEY.enter, "Can't force push refs to remote");
				assert.deepEqual(subjects(repository, '-C', remote), ['zdalny', 'Początek']);
				assert.deepEqual(subjects(repository), ['Moje', 'Początek']);

				repository.git('checkout', '-q', '-b', 'praca', '--no-track');
				repository.write('a.txt', 'dalej\n');
				repository.git('add', '-A');
				await app.until(() => app.status.includes('⎇ praca'), 'nowa gałąź');
				// Po commicie fokus został na przycisku.
				await app.press(KEY.shiftTab + 'Dalej' + KEY.tab + KEY.right, 'Amend & Force Push');
				await app.press(MOUSE.click(app.find('Commit & Force Push')), 'has no remote branch');
				await app.press(KEY.enter, 'Published to origin/praca');
				assert.deepEqual(subjects(repository, '-C', remote), ['zdalny', 'Początek'], 'main bez zmian');
				assert.equal(repository.git('-C', remote, 'log', '-1', '--format=%s', 'praca').trim(), 'Dalej');
			}));
	});

	it('w trakcie scalania nie tworzy gałęzi ani nie poprawia commita, bo scalanie by przepadło', () =>
		withRepository(
			async (app, repository, fixture) => {
				await app.press(OPEN_GIT, shows(app, ['⌄ Changes 1', 'nowy.txt U']), 'lista zmian');
				await app.press(describeAndOpenMenu('Scalenie'), 'Create New Branch & Commit');
				// Scalanie zaczyna się w terminalu już po otwarciu menu.
				repository.git('merge', '-q', '--no-commit', 'inna');
				await app.press(MOUSE.click(app.find('Create New Branch')), 'Finish or abort the merge first.');
				await app.until('Staged Changes');
				await app.press(run('git commit (amend)'), 'Finish or abort the merge first.');
				await app.press(MOUSE.click(app.find('│ ⌄ ', 2)), 'Amend & Force Push');
				assert.deepEqual(enabledItems(app), []);
				assert.ok(fs.existsSync(path.join(fixture.work, '.git/MERGE_HEAD')));
				assert.deepEqual([current(repository), subjects(repository)[0]], ['main', 'main']);
			},
			{
				change: repository => {
					repository.git('checkout', '-q', '-b', 'inna');
					commit(repository, 'b.txt', 'z gałęzi\n', 'inna');
					repository.git('checkout', '-q', 'main');
					commit(repository, 'a.txt', 'z main\n', 'main');
					repository.write('nowy.txt', 'nowy\n');
				},
			},
		));

	it('mieści się w oknie 80×24', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				assert.match(text(app), /✓ Commit +│ ⌄ /);
				await app.press(KEY.shiftTab, '[✓ Commit]');
				await app.press(KEY.right, 'Amend & Force Push');
				for (const item of MENU) {
					assert.ok(text(app).includes(item), item);
				}
				assert.ok(app.screen.every(line => line.length <= 80));
			},
			{ change: editAll, cols: 80, rows: 24 },
		));
});
