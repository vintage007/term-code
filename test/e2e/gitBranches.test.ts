import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { createScript, type TestRepository } from '../gitRepository.js';
import { serveRepository } from '../httpRepository.js';
import {
	addRemote,
	commit,
	current,
	hasNot,
	OPEN_GIT,
	pushFromElsewhere,
	run,
	shows,
	stopsDrawing,
	text,
	withRepository,
} from './gitHarness.js';
import { copied, KEY, MOUSE, PROGRAM, type App, type Fixture } from './harness.js';

const statusShows = (app: App, value: string | RegExp) => (): boolean =>
	typeof value === 'string' ? app.status.includes(value) : value.test(app.status);

describe('branches in the program', { concurrency: 4 }, () => {
	it('shows the branch on the status bar, also one changed in the terminal', () =>
		withRepository(async (app, repository) => {
			await app.until(statusShows(app, '⎇ main'), 'branch on the status bar');
			await stopsDrawing(app);
			repository.git('checkout', '-q', '-b', 'z-terminala');
			await app.until(statusShows(app, '⎇ z-terminala'), 'branch changed outside the program');
		}));

	it('notices a branch changed in the terminal right away, also when Git is slow', async () => {
		// Without watching the repository the program would ask Git again only after a time many times longer than the answer took.
		const slowGit = createScript('git', `sleep 0.4\nPATH='${process.env['PATH']}' exec git "$@"`);
		await withRepository(
			async (app, repository) => {
				await app.until(statusShows(app, '⎇ main'), 'branch on the status bar');
				await stopsDrawing(app);
				repository.git('checkout', '-q', '-b', 'z-terminala');
				await app.until(statusShows(app, '⎇ z-terminala'), 'branch changed outside the program');
			},
			{ command: ['env', `PATH=${slowGit.folder}:${process.env['PATH']}`, ...PROGRAM] },
		).finally(slowGit.remove);
	});

	it('in an untrusted repository shows no branch, and the command leads to the trust question', async () => {
		const trap = createScript('pulapka', 'touch "$0.uruchomiono"');
		await withRepository(
			async app => {
				await app.until('a.txt');
				await stopsDrawing(app);
				assert.doesNotMatch(app.status, /⎇/);
				await app.press(run('git checkout to'), 'Do you trust');
				assert.equal(fs.existsSync(`${trap.file}.uruchomiono`), false);
				await app.press(KEY.enter, statusShows(app, '⎇ main'), 'branch after the approval');
			},
			{ isTrusted: false, change: repository => repository.git('config', 'core.fsmonitor', trap.file) },
		).finally(trap.remove);
	});

	it('switches to a branch chosen from the list, and the open file shows its content', () =>
		withRepository(
			async (app, repository) => {
				await app.press(KEY.ctrl('p') + 'a.txt', /a\.txt +(file|recently)/);
				await app.press(KEY.enter, /1 {2}raz/);
				await app.until(statusShows(app, '⎇ main'), 'branch');
				await app.press(MOUSE.click(app.find('⎇ main')), 'Create new branch...');
				await app.until(/^.*inna +.*Zmiana na innej/);
				assert.match(text(app), /│ \+ Create new branch from\.\.\. .*\n.*branches/);
				// A similar name is higher on the list, but exactly the typed one should be selected.
				await app.press('inna', hasNot(app, /^.*│ main /m));
				await app.press(KEY.enter, statusShows(app, /⎇ inna /), 'another branch');
				await app.until(/1 {2}inny/);
				assert.equal(current(repository), 'inna');
			},
			{
				change: repository => {
					repository.git('checkout', '-q', '-b', 'inna');
					commit(repository, 'a.txt', 'inny\n', 'Zmiana na innej');
					repository.git('checkout', '-q', '-b', 'inna-nowsza');
					commit(repository, 'n.txt', 'n\n');
					repository.git('checkout', '-q', 'main');
				},
			},
		));

	it('creates a branch: from a name typed on the list or in a separate field', () =>
		withRepository(async (app, repository) => {
			await app.until(statusShows(app, '⎇ main'), 'branch');
			// Without waiting: the list should take over the keys right after the command.
			await app.press(run('git checkout to') + 'nowa praca', /│ \+ Create new branch\.\.\. /);
			await app.press(KEY.enter, statusShows(app, '⎇ nowa-praca'), 'new branch');
			assert.equal(current(repository), 'nowa-praca');

			// "Create Branch From..." is first on the list, as in VS Code.
			await app.press(KEY.f1 + 'git create branch' + KEY.down + KEY.enter + 'main', 'Branch "main" already exists');
			await app.press(KEY.enter + ' 2', 'The new branch will be "main-2"');
			await app.press(KEY.enter, statusShows(app, '⎇ main-2'), 'second branch');

			commit(repository, 'n.txt', 'n\n');
			await app.press(run('git create branch from') + 'nowa' + KEY.enter + 'od-nowej' + KEY.enter, statusShows(app, '⎇ od-nowej'), 'third');
			assert.equal(repository.git('rev-parse', 'od-nowej'), repository.git('rev-parse', 'nowa-praca'));
		}));

	it('deletes a branch, and asks about an unmerged one', () =>
		withRepository(
			async (app, repository) => {
				await app.until(statusShows(app, '⎇ main'), 'branch');
				await app.press(run('git delete branch'), /│ niescalona/);
				assert.doesNotMatch(text(app), /│ main /, 'the current branch cannot be deleted');
				await app.press(KEY.enter, 'is not fully merged');
				await app.press(KEY.escape, hasNot(app, 'fully merged'));
				assert.match(repository.git('branch'), /niescalona/);
				await app.press(run('git delete branch'), /│ niescalona/);
				await app.press(KEY.enter, 'is not fully merged');
				await app.press(KEY.enter, 'Deleted branch niescalona');
				assert.doesNotMatch(repository.git('branch'), /niescalona/);
			},
			{
				change: repository => {
					repository.git('checkout', '-q', '-b', 'niescalona');
					commit(repository, 'n.txt', 'n\n');
					repository.git('checkout', '-q', 'main');
				},
			},
		));

	describe('changes that a switch would overwrite', () => {
		const change = (repository: TestRepository): void => {
			repository.git('checkout', '-q', '-b', 'inna');
			commit(repository, 'a.txt', 'RAZ\ndwa\ntrzy\n');
			repository.git('checkout', '-q', 'main');
			repository.write('a.txt', 'raz\ndwa\nTRZY\n');
		};
		const toOther = run('git checkout to') + 'inna' + KEY.enter;

		it('stashes and restores', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'branch');
					await app.press(toOther, 'would be overwritten by checkout');
					assert.match(text(app), /\[Stash & Checkout\] {3}Migrate {4}Force Checkout {4}Cancel/, 'all buttons fit in the window');
					await app.press(KEY.enter, 'Your changes were stashed');
					assert.deepEqual([current(repository), repository.status()], ['inna', []]);
					repository.git('checkout', '-q', 'main');
					await app.press(run('git pop latest'), 'Restored the latest stash');
					assert.equal(repository.read('a.txt'), 'raz\ndwa\nTRZY\n');
					await app.press(run('git pop latest'), 'There are no stashes');
				},
				{ change },
			));

		it('moves to the other branch', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'branch');
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.enter, statusShows(app, '⎇ inna'), 'another branch');
					assert.equal(repository.read('a.txt'), 'RAZ\ndwa\nTRZY\n');
				},
				{ change },
			));

		it('discards only after a second confirmation', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'branch');
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.tab + KEY.enter, 'FOREVER LOST');
					await app.press(KEY.escape, hasNot(app, 'FOREVER LOST'));
					assert.deepEqual([current(repository), repository.status()], ['main', [' M a.txt']]);
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.tab + KEY.enter, 'FOREVER LOST');
					await app.press(KEY.enter, statusShows(app, '⎇ inna'), 'another branch');
					assert.equal(repository.read('a.txt'), 'RAZ\ndwa\ntrzy\n');
				},
				{ change },
			));
	});

	describe('another server', () => {
		it('publishes a new branch, then pushes and pulls commits', () =>
			withRepository(async (app, repository, fixture) => {
				await app.until(statusShows(app, '⎇ main'), 'branch');
				await app.press(run('git push'), 'no remotes configured to push to');
				await app.press(KEY.escape, hasNot(app, 'no remotes'));
				const remote = addRemote(repository, fixture);
				repository.git('checkout', '-q', '-b', 'praca');
				await app.until(statusShows(app, '⇡ Publish'), 'the branch is not on the server');
				await app.press(OPEN_GIT, '⇡ Publish Branch');
				await app.press(KEY.tab, '[⇡ Publish Branch]');
				await app.press(KEY.enter, 'Published to origin/praca');
				assert.equal(repository.git('-C', remote, 'branch', '--list', 'praca').trim(), 'praca');
				await app.until(statusShows(app, /↻ /), 'branch connected');

				commit(repository, 'n.txt', 'n\n');
				await app.until(/↻ Sync Changes 0↓ 1↑/);
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit to push');
				await app.press(KEY.enter, 'pull and push commits from');
				await app.press(KEY.tab + KEY.enter, 'Synchronized with origin/praca');
				assert.equal(repository.git('-C', remote, 'log', '-1', '--format=%s', 'praca').trim(), 'n.txt');

				// The second time the program no longer asks.
				commit(repository, 'm.txt', 'm\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'next commit');
				await app.press(MOUSE.click(app.find('↻ 0↓ 1↑')), hasNot(app, /0↓ 1↑|Syncing/), 'commit pushed');
				assert.equal(repository.git('-C', remote, 'log', '-1', '--format=%s', 'praca').trim(), 'm.txt');
			}));

		it('when there are commits on both sides, asks how to join them', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'z.txt', 'z\n');
				commit(repository, 'n.txt', 'n\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit to push');
				await app.press(run('git push'), 'Try running "Pull" first');
				await app.press(KEY.escape, hasNot(app, 'Try running'));
				await app.press(run('git fetch'), statusShows(app, '↻ 1↓ 1↑'), 'after fetching it is visible that they need joining');
				await app.press(run('git pull'), 'have new commits');
				await app.press(KEY.tab + KEY.enter, 'Pulled from origin/main');
				assert.deepEqual(repository.git('log', '--format=%s').trim().split('\n'), ['n.txt', 'zdalny', 'Początek']);
			}));

		it('a question asked in the background waits until the user answers the previous one', async () => {
			const ssh = createScript('ssh', 'while [ ! -e "$0.dalej" ]; do sleep 0.05; done\nexec git-upload-pack "$(cat "$0.adres")"');
			await withRepository(async (app, repository, fixture) => {
				fs.writeFileSync(`${ssh.file}.adres`, addRemote(repository, fixture));
				pushFromElsewhere(repository, fixture, 'z.txt', 'z\n');
				commit(repository, 'n.txt', 'n\n');
				repository.git('config', 'core.sshCommand', ssh.file);
				repository.git('config', 'ssh.variant', 'ssh');
				repository.git('remote', 'set-url', 'origin', 'git@serwer:x.git');
				repository.write('a.txt', 'zmiana\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit to push');
				await app.press(OPEN_GIT, shows(app, ['⌄ Changes 1', 'a.txt M']), 'list of changes');
				await app.press(run('git pull'), statusShows(app, 'Syncing...'), 'pulling in progress');
				await app.press(KEY.backspace, "discard changes in 'a.txt'?");
				fs.writeFileSync(`${ssh.file}.dalej`, '');
				await app.until(statusShows(app, '↻ Syncing...'), 'question in the background');
				await stopsDrawing(app);
				assert.match(text(app), /discard changes in 'a\.txt'\?/);
				await app.press(KEY.enter, 'have new commits');
				// The next question appears right away, while Git still discards the changes in the background.
				await app.until(hasNot(app, 'a.txt'), 'changes discarded');
				assert.deepEqual(repository.status(), []);
				await app.press(KEY.enter, 'Pulled from origin/main');
			}).finally(ssh.remove);
		});

		it('a rebase conflict is resolved on the list of changes', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'a.txt', 'z serwera\n');
				commit(repository, 'a.txt', 'moje\n', 'Mój commit');
				await app.press(OPEN_GIT, 'Message (');
				await app.press(run('git pull (rebase)'), 'There are merge conflicts');
				await app.until(statusShows(app, '(Rebasing)'), 'rebase in progress');
				await app.until(shows(app, ['⌄ Merge Changes 1', 'a.txt !']), 'conflict on the list');
				repository.write('a.txt', 'razem\n');
				await app.press(KEY.tab.repeat(2) + '+', shows(app, ['⌄ Staged Changes 1', 'a.txt M']), 'conflict resolved');
				await app.press(KEY.shiftTab, '[✓ Continue]');
				await app.press(KEY.enter, 'Rebase completed');
				await app.until(statusShows(app, /⎇ main .*↻ 0↓ 1↑/), 'back on the branch');
				assert.deepEqual(repository.git('log', '--format=%s').trim().split('\n'), ['Mój commit', 'zdalny', 'Początek']);
			}));

		it('a merge in progress can be aborted', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'a.txt', 'z serwera\n');
				commit(repository, 'a.txt', 'moje\n');
				await app.until(statusShows(app, '⎇ main'), 'branch');
				await app.press(KEY.f1 + 'git abort merge', 'similar commands');
				assert.doesNotMatch(text(app), /│ Git: Abort/, 'there is nothing to abort');
				await app.press(KEY.escape, hasNot(app, 'similar commands'));
				await app.press(run('git pull'), 'have new commits');
				await app.press(KEY.enter, 'merge conflicts');
				await app.until(statusShows(app, '(Merging)'), 'merge in progress');
				await app.press(run('git abort merge'), () => !app.status.includes('Merging'), 'merge aborted');
				assert.equal(repository.read('a.txt'), 'moje\n');
			}));
	});

	describe('passwords', () => {
		const PASSWORD = 'tajne ą"$(x)';
		/** The most detailed log contains everything typed except for these passwords. */
		const command = [...PROGRAM, '--log', 'trace'];
		const withPassword = (run: (app: App, repository: TestRepository, fixture: Fixture) => Promise<void>): Promise<void> =>
			withRepository(
				async (app, repository, fixture) => {
					const remote = await serveRepository(addRemote(repository, fixture), { user: 'ja', password: PASSWORD });
					repository.git('remote', 'set-url', 'origin', remote.url);
					try {
						await app.until(statusShows(app, '↻'), 'branch connected');
						await run(app, repository, fixture);
					} finally {
						remote.close();
					}
				},
				{ command },
			);

		it('asks in a window, and neither shows nor copies the password', () =>
			withPassword(async (app, _repository, fixture) => {
				await app.press(run('git fetch'), /Username for 'http:\/\/127/);
				await app.press('ja', /│ ja /);
				await app.press(KEY.enter, /Password for 'http:\/\/ja@127/);
				await app.press(PASSWORD.slice(0, -1), new RegExp(`│ ${'•'.repeat(PASSWORD.length - 1)} `));
				// Neither copying nor cutting may carry the password out to the clipboard.
				app.send(KEY.ctrl('a'), KEY.ctrl('c'), KEY.ctrl('x'), KEY.end);
				await app.press(PASSWORD.slice(-1), new RegExp(`│ ${'•'.repeat(PASSWORD.length)} `));
				await app.press(KEY.enter, 'Fetched the latest commits');
				assert.deepEqual(copied(app), []);
				assert.doesNotMatch(app.output, /tajne/);
				// In the next window it cannot be recovered with undo.
				await app.press(KEY.ctrl('p') + KEY.ctrl('z'), 'Search files by name');
				assert.doesNotMatch(app.output, /tajne/);
				for (const log of fs.readdirSync(path.join(fixture.data, 'logs'))) {
					const entries = fs.readFileSync(path.join(fixture.data, 'logs', log), 'utf8');
					assert.doesNotMatch(entries, /tajne/);
					assert.ok(log.includes('server') || entries.includes('[trace] input {"type":"text","isPassword":true}'));
				}
			}));

		it('waits for a touch of a hardware key, and Enter does not close the question', () =>
			withRepository(async (app, repository, fixture) => {
				const remote = addRemote(repository, fixture);
				// SSH stops the asking program when the key has been touched.
				const ssh = createScript(
					'ssh',
					`"$SSH_ASKPASS" "Confirm user presence for key X" &\nuntil [ -e "$0.touched" ]; do sleep 0.05; done\nkill $!\nwait\nexec git-upload-pack '${remote}'`,
				);
				try {
					repository.git('config', 'core.sshCommand', ssh.file);
					repository.git('config', 'ssh.variant', 'ssh');
					repository.git('remote', 'set-url', 'origin', 'git@serwer.example:x.git');
					await app.until(statusShows(app, '↻'), 'branch connected');
					await app.press(run('git fetch'), 'Touch your security key');
					await app.press('a' + KEY.enter + 'b', /│ •• /);
					fs.writeFileSync(`${ssh.file}.touched`, '');
					await app.until('Fetched the latest commits');
					assert.doesNotMatch(text(app), /Confirm user presence/);
				} finally {
					ssh.remove();
				}
			}));

		it('Escape stops without an error message, and a click outside does not close the question', () =>
			withPassword(async app => {
				await app.press(run('git fetch'), 'Username for');
				await app.until(statusShows(app, 'Syncing...'), 'pulling in progress');
				await app.press(MOUSE.click({ x: 60, y: 20 }) + 'x', /│ x /);
				await app.press(KEY.escape, hasNot(app, 'Username for'));
				await app.until(() => !app.status.includes('Syncing'), 'end of pulling');
				await stopsDrawing(app);
				assert.doesNotMatch(text(app), /⊗|Canceled/);
			}));

		it('connects to an unknown SSH server only after "yes" is chosen', async () => {
			const ssh = createScript(
				'ssh',
				`test "$("$SSH_ASKPASS" "The authenticity of host 'serwer (1.2.3.4)' can't be established.
ED25519 key fingerprint is SHA256:abc.
Are you sure you want to continue connecting (yes/no/[fingerprint])? ")" = yes || { echo "Host key verification failed." >&2; exit 255; }
exec git-upload-pack "$(cat "$0.adres")"`,
			);
			await withRepository(async (app, repository, fixture) => {
				fs.writeFileSync(`${ssh.file}.adres`, addRemote(repository, fixture));
				repository.git('config', 'core.sshCommand', ssh.file);
				repository.git('config', 'ssh.variant', 'ssh');
				repository.git('remote', 'set-url', 'origin', 'git@serwer:x.git');
				await app.until(statusShows(app, '↻'), 'branch connected');
				const ask = run('git fetch');
				await app.press(ask, 'key fingerprint is SHA256:abc.');
				assert.match(text(app), /Are you sure you want to continue connecting\?/);
				// Enter pressed by accident means a refusal.
				await app.press(KEY.enter, hasNot(app, 'fingerprint'));
				await app.until(() => !app.status.includes('Syncing'), 'stopped');
				assert.doesNotMatch(text(app), /Fetched/);
				await app.press(ask, 'key fingerprint is SHA256:abc.');
				await app.press(KEY.down + KEY.enter, 'Fetched the latest commits');
			}).finally(ssh.remove);
		});
	});

	it("control characters in a branch name and in a server's question do not reach the terminal", async () => {
		const ssh = createScript('ssh', `"$SSH_ASKPASS" "$(printf 'zle\\033]0;tytul\\007 pytanie')"; exit 255`);
		await withRepository(async (app, repository) => {
			repository.git('remote', 'add', 'origin', 'git@serwer:x.git');
			repository.git('config', 'core.sshCommand', ssh.file);
			await app.until(statusShows(app, 'Publish'), 'branch to push');
			await app.press(run('git fetch'), /zle.*pytanie/);
			assert.ok(!app.output.includes('\x1b]0;tytul'));
		}).finally(ssh.remove);
	});

	it('fits in an 80×24 window, and a long branch name is shortened', () =>
		withRepository(
			async app => {
				await app.until(statusShows(app, /⎇ bardzo-dluga-nazwa.*…/), 'shortened branch');
				await app.press(run('git checkout to'), 'Create new branch from...');
				await app.until('branches');
				assert.ok(app.screen.every(line => line.length <= 80));
			},
			{
				cols: 80,
				rows: 24,
				change: repository => repository.git('checkout', '-q', '-b', 'bardzo-dluga-nazwa-galezi-ktora-sie-nie-zmiesci'),
			},
		));
});
