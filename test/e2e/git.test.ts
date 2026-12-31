import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { createScript } from '../gitRepository.js';
import { ALL, editAll, files, hasNot, OPEN_GIT, shows, stopsDrawing, text, withRepository } from './gitHarness.js';
import { KEY, MOUSE, withApp } from './harness.js';

describe('Git', { concurrency: 4 }, () => {
	it('asks about trust before it runs Git, and remembers the approval', async () => {
		const trap = createScript('pulapka', 'touch "$0.uruchomiono"'),
			wasRun = (): boolean => fs.existsSync(`${trap.file}.uruchomiono`);
		await withRepository(
			async (app, _repository, fixture) => {
				await app.until('a.txt');
				await app.press(OPEN_GIT, 'Do you trust');
				assert.equal(wasRun(), false);
				await app.press(KEY.enter, shows(app, ALL), 'list of changes');
				assert.equal(wasRun(), true, 'after the approval Git runs a program from the repository settings');
				const list = JSON.parse(fs.readFileSync(path.join(fixture.data, 'trusted-folders.json'), 'utf8')) as { folders: string[] };
				assert.deepEqual(list.folders, [fixture.work]);
				await app.press('+', 'Staged Changes', 'after the approval the focus is on the list');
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

	it('says that the folder has no repository', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(OPEN_GIT, "doesn't have a Git");
		}));

	it('plus stages successive files, and minus unstages them', () =>
		withRepository(
			async (app, repository) => {
				await app.until('a.txt');
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				assert.match(app.tabs, /⎇ main/);
				// Without waiting between keys: the second plus already concerns the next file.
				await app.press('++', shows(app, ['⌄ Staged Changes 2', 'a.txt M', 'b.txt M', '⌄ Changes 1', 'nowy.txt U']), 'two files staged');
				assert.deepEqual(repository.status(), ['M  a.txt', 'M  b.txt', '?? nowy.txt']);
				await app.press(
					KEY.up.repeat(2) + '-',
					shows(app, ['⌄ Staged Changes 1', 'a.txt M', '⌄ Changes 2', 'b.txt M', 'nowy.txt U']),
					'one unstaged',
				);
				// On a header an action concerns the whole group.
				await app.press(KEY.down + '=', shows(app, ['⌄ Staged Changes 3', 'a.txt M', 'b.txt M', 'nowy.txt A']), 'the whole group');
			},
			{ change: editAll },
		));

	it('discards changes only after confirmation', () =>
		withRepository(
			async (app, repository, { file }) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press(KEY.backspace, "discard changes in 'a.txt'?");
				await app.press(KEY.escape, hasNot(app, 'discard changes'));
				assert.equal(repository.read('a.txt'), 'raz\nzmiana\ntrzy\n');
				await app.press(KEY.delete, "discard changes in 'a.txt'?");
				await app.press(KEY.enter, shows(app, ['⌄ Changes 2', 'b.txt M', 'nowy.txt U']), 'changes discarded');
				assert.equal(repository.read('a.txt'), files['a.txt']);
				await app.press(KEY.left + KEY.backspace, 'DELETE the following untracked');
				await app.press(KEY.enter, shows(app, ['⌄ Changes 1', 'nowy.txt U']), 'the new file stayed');
				await app.press(KEY.down + KEY.backspace, 'FOREVER LOST');
				await app.press(KEY.enter, () => !fs.existsSync(file('nowy.txt')), 'the file was deleted');
				assert.deepEqual(repository.status(), []);
			},
			{ change: editAll },
		));

	it('commits changes with a message of several lines', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press('+', 'Staged Changes');
				// Tab from the list leads to the message, and from there to the button.
				await app.press(KEY.tab + 'Poprawka +-' + KEY.enter + KEY.enter + 'Drugi akapit', 'Drugi akapit');
				await app.press(KEY.tab, '[✓ Commit]');
				await app.press(KEY.enter, 'Committed: Poprawka');
				assert.equal(repository.git('log', '-1', '--format=%B').trim(), 'Poprawka +-\n\nDrugi akapit');
				await app.until(shows(app, ['⌄ Changes 2', 'b.txt M', 'nowy.txt U']), 'the unstaged ones stayed');
				await app.until('Message (');
			},
			{ change: editAll },
		));

	it('without staged changes asks about all of them, and without a message asks for one', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press(KEY.shiftTab + KEY.enter, 'Would you like to stage all');
				await app.press(KEY.enter, 'Please provide a commit');
				assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
				await app.press('Wszystko', hasNot(app, 'Please provide'));
				await app.press('\x1b[13;5u', 'Would you like to stage all', 'Ctrl+Enter in the message commits');
				await app.press(KEY.enter, 'Committed: Wszystko');
				assert.deepEqual(repository.status(), []);
				await app.press(KEY.f1 + 'git commit staged' + KEY.enter, 'There are no changes to commit.');
			},
			{ change: editAll },
		));

	it('shows why a commit failed and keeps the message', async () => {
		const hook = createScript('pre-commit', 'echo "Najpierw popraw testy" >&2; exit 1');
		await withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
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

	it('before a commit asks about unsaved files', () =>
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

	it('sees changes made outside the program, and without changes draws nothing', () =>
		withRepository(async (app, repository) => {
			await app.press(OPEN_GIT, 'Message (');
			await app.press('Opis' + KEY.enter + 'w dwóch wierszach', 'w dwóch');
			await stopsDrawing(app);
			repository.write('src/c.txt', 'z terminala\n');
			await app.until(shows(app, ['⌄ Changes 1', 'c.txt src M']), 'a change from outside');
			repository.git('add', '-A');
			await app.until(shows(app, ['⌄ Staged Changes 1', 'c.txt src M']), 'staged from outside');
		}));

	it('opens a file with a conflict for fixing and asks before staging it', () =>
		withRepository(
			async (app, repository) => {
				await app.press(OPEN_GIT, shows(app, ['⌄ Merge Changes 1', 'a.txt !']), 'list of conflicts');
				await app.press(KEY.enter, /<<<<<<< HEAD/);
				await app.press(OPEN_GIT + '+', "stage 'a.txt' with merge");
				await app.press(KEY.escape, hasNot(app, 'with merge'));
				repository.write('a.txt', 'razem\n');
				await app.press('+', shows(app, ['⌄ Staged Changes 1', 'a.txt M']), 'a resolved conflict needs no question');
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

	it('control characters in a file name and a branch do not reach the terminal', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, /zły.*U/);
				await app.press(KEY.enter, /zły.*×/);
				assert.ok(!app.output.includes('\x1b]0;tytuł'));
			},
			{ change: repository => repository.write('zły\x1b]0;tytuł\x07.txt', 'x') },
		));

	it('fits in an 80×24 window', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press(KEY.enter, /2- dwa +│ +2\+ zmiana/);
				assert.ok(app.screen.every(line => line.length <= 80));
			},
			{ change: editAll, cols: 80, rows: 24 },
		));

	describe('mouse', () => {
		it('a click shows changes, and the signs in the line stage and discard', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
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

		it('the right button opens the menu of a change', () =>
			withRepository(
				async (app, repository) => {
					await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
					await app.press(MOUSE.rightClick(app.find('b.txt')), 'Discard Changes');
					assert.doesNotMatch(text(app), /Unstage/);
					await app.press(MOUSE.click(app.find('Stage Changes')), 'Staged Changes');
					assert.deepEqual(repository.status(), [' M a.txt', 'M  b.txt', '?? nowy.txt']);
				},
				{ change: editAll },
			));
	});
});
