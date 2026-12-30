import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { createScript, type TestRepository } from '../gitRepository.js';
import { serveRepository } from '../httpRepository.js';
import { hasNot, OPEN_GIT, shows, stopsDrawing, text, withRepository } from './gitHarness.js';
import { copied, KEY, MOUSE, type App, type Fixture } from './harness.js';

/** Zakłada puste repozytorium, które udaje inny serwer, i wysyła do niego bieżącą gałąź. */
const addRemote = (repository: TestRepository, fixture: Fixture, name = 'origin'): string => {
	const remote = path.join(fixture.root, `${name}.git`);
	repository.git('init', '-q', '--bare', '-b', 'main', remote);
	repository.git('remote', 'add', name, remote);
	repository.git('push', '-q', '-u', name, 'HEAD');
	return remote;
};
/** Ktoś inny wysyła commit na ten sam serwer. */
const pushFromElsewhere = (repository: TestRepository, fixture: Fixture, name: string, content: string): void => {
	const other = path.join(fixture.root, 'inny'),
		git = (...args: string[]): string => repository.git('-C', other, '-c', 'user.name=Inny', '-c', 'user.email=inny@example.com', ...args);
	repository.git('clone', '-q', path.join(fixture.root, 'origin.git'), other);
	fs.writeFileSync(path.join(other, name), content);
	git('add', '-A');
	git('commit', '-q', '-m', 'zdalny');
	git('push', '-q', 'origin', 'main');
};
const commit = (repository: TestRepository, name: string, content: string, message = name): void => {
	repository.write(name, content);
	repository.git('add', '-A');
	repository.git('commit', '-q', '-m', message);
};
const current = (repository: TestRepository): string => repository.git('branch', '--show-current').trim();
const run = (command: string): string => KEY.f1 + command + KEY.enter;
const statusShows = (app: App, value: string | RegExp) => (): boolean =>
	typeof value === 'string' ? app.status.includes(value) : value.test(app.status);

describe('gałęzie w programie', { concurrency: 4 }, () => {
	it('pokazuje gałąź na pasku stanu, także zmienioną w terminalu', () =>
		withRepository(async (app, repository) => {
			await app.until(statusShows(app, '⎇ main'), 'gałąź na pasku stanu');
			await stopsDrawing(app);
			repository.git('checkout', '-q', '-b', 'z-terminala');
			await app.until(statusShows(app, '⎇ z-terminala'), 'gałąź zmieniona poza programem');
		}));

	it('w niezaufanym repozytorium nie pokazuje gałęzi, a polecenie prowadzi do pytania o zaufanie', async () => {
		const trap = createScript('pulapka', 'touch "$0.uruchomiono"');
		await withRepository(
			async app => {
				await app.until('a.txt');
				await stopsDrawing(app);
				assert.doesNotMatch(app.status, /⎇/);
				await app.press(run('git checkout to'), 'Do you trust');
				assert.equal(fs.existsSync(`${trap.file}.uruchomiono`), false);
				await app.press(KEY.enter, statusShows(app, '⎇ main'), 'gałąź po zgodzie');
			},
			{ isTrusted: false, change: repository => repository.git('config', 'core.fsmonitor', trap.file) },
		).finally(trap.remove);
	});

	it('przełącza na gałąź wybraną z listy, a otwarty plik pokazuje jej treść', () =>
		withRepository(
			async (app, repository) => {
				await app.press(KEY.ctrl('p') + 'a.txt', /a\.txt +(file|recently)/);
				await app.press(KEY.enter, /1 {2}raz/);
				await app.press(MOUSE.click(app.find('⎇ main')), 'Create new branch...');
				await app.until(/^.*inna +.*Zmiana na innej/);
				assert.match(text(app), /│ \+ Create new branch from\.\.\. .*\n.*branches/);
				// Podobna nazwa jest na liście wyżej, ale wybrana ma być dokładnie ta wpisana.
				await app.press('inna', hasNot(app, /^.*│ main /m));
				await app.press(KEY.enter, statusShows(app, /⎇ inna /), 'inna gałąź');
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

	it('tworzy gałąź: z nazwy wpisanej na liście albo w osobnym polu', () =>
		withRepository(async (app, repository) => {
			await app.until(statusShows(app, '⎇ main'), 'gałąź');
			// Bez czekania: lista ma przejąć klawisze od razu po poleceniu.
			await app.press(run('git checkout to') + 'nowa praca', /│ \+ Create new branch\.\.\. /);
			await app.press(KEY.enter, statusShows(app, '⎇ nowa-praca'), 'nowa gałąź');
			assert.equal(current(repository), 'nowa-praca');

			// Pierwsze na liście jest „Create Branch From...”, jak w VS Code.
			await app.press(KEY.f1 + 'git create branch' + KEY.down + KEY.enter + 'main', 'Branch "main" already exists');
			await app.press(KEY.enter + ' 2', 'The new branch will be "main-2"');
			await app.press(KEY.enter, statusShows(app, '⎇ main-2'), 'druga gałąź');

			commit(repository, 'n.txt', 'n\n');
			await app.press(
				run('git create branch from') + 'nowa' + KEY.enter + 'od-nowej' + KEY.enter,
				statusShows(app, '⎇ od-nowej'),
				'trzecia',
			);
			assert.equal(repository.git('rev-parse', 'od-nowej'), repository.git('rev-parse', 'nowa-praca'));
		}));

	it('usuwa gałąź, a o niescaloną pyta', () =>
		withRepository(
			async (app, repository) => {
				await app.until(statusShows(app, '⎇ main'), 'gałąź');
				await app.press(run('git delete branch'), /│ niescalona/);
				assert.doesNotMatch(text(app), /│ main /, 'bieżącej gałęzi usunąć się nie da');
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

	describe('zmiany, które przełączenie by nadpisało', () => {
		const change = (repository: TestRepository): void => {
			repository.git('checkout', '-q', '-b', 'inna');
			commit(repository, 'a.txt', 'RAZ\ndwa\ntrzy\n');
			repository.git('checkout', '-q', 'main');
			repository.write('a.txt', 'raz\ndwa\nTRZY\n');
		};
		const toOther = run('git checkout to') + 'inna' + KEY.enter;

		it('chowa i przywraca', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'gałąź');
					await app.press(toOther, 'would be overwritten by checkout');
					assert.match(
						text(app),
						/\[Stash & Checkout\] {3}Migrate {4}Force Checkout {4}Cancel/,
						'wszystkie przyciski mieszczą się w oknie',
					);
					await app.press(KEY.enter, 'Your changes were stashed');
					assert.deepEqual([current(repository), repository.status()], ['inna', []]);
					repository.git('checkout', '-q', 'main');
					await app.press(run('git pop latest'), 'Restored the latest stash');
					assert.equal(repository.read('a.txt'), 'raz\ndwa\nTRZY\n');
					await app.press(run('git pop latest'), 'There are no stashes');
				},
				{ change },
			));

		it('przenosi na drugą gałąź', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'gałąź');
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.enter, statusShows(app, '⎇ inna'), 'inna gałąź');
					assert.equal(repository.read('a.txt'), 'RAZ\ndwa\nTRZY\n');
				},
				{ change },
			));

		it('odrzuca dopiero po drugim potwierdzeniu', () =>
			withRepository(
				async (app, repository) => {
					await app.until(statusShows(app, '⎇ main'), 'gałąź');
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.tab + KEY.enter, 'FOREVER LOST');
					await app.press(KEY.escape, hasNot(app, 'FOREVER LOST'));
					assert.deepEqual([current(repository), repository.status()], ['main', [' M a.txt']]);
					await app.press(toOther, 'would be overwritten by checkout');
					await app.press(KEY.tab + KEY.tab + KEY.enter, 'FOREVER LOST');
					await app.press(KEY.enter, statusShows(app, '⎇ inna'), 'inna gałąź');
					assert.equal(repository.read('a.txt'), 'RAZ\ndwa\ntrzy\n');
				},
				{ change },
			));
	});

	describe('inny serwer', () => {
		it('publikuje nową gałąź, a potem wysyła i pobiera commity', () =>
			withRepository(async (app, repository, fixture) => {
				await app.until(statusShows(app, '⎇ main'), 'gałąź');
				await app.press(run('git push'), 'no remotes configured to push to');
				await app.press(KEY.escape, hasNot(app, 'no remotes'));
				const remote = addRemote(repository, fixture);
				repository.git('checkout', '-q', '-b', 'praca');
				await app.until(statusShows(app, '⇡ Publish'), 'gałęzi nie ma na serwerze');
				await app.press(OPEN_GIT, '⇡ Publish Branch');
				await app.press(KEY.tab, '[⇡ Publish Branch]');
				await app.press(KEY.enter, 'Published to origin/praca');
				assert.equal(repository.git('-C', remote, 'branch', '--list', 'praca').trim(), 'praca');
				await app.until(statusShows(app, /↻ /), 'gałąź połączona');

				commit(repository, 'n.txt', 'n\n');
				await app.until(/↻ Sync Changes 0↓ 1↑/);
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit do wysłania');
				await app.press(KEY.enter, 'pull and push commits from');
				await app.press(KEY.tab + KEY.enter, 'Synchronized with origin/praca');
				assert.equal(repository.git('-C', remote, 'log', '-1', '--format=%s', 'praca').trim(), 'n.txt');

				// Drugi raz program już nie pyta.
				commit(repository, 'm.txt', 'm\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'następny commit');
				await app.press(MOUSE.click(app.find('↻ 0↓ 1↑')), hasNot(app, /0↓ 1↑|Syncing/), 'commit wysłany');
				assert.equal(repository.git('-C', remote, 'log', '-1', '--format=%s', 'praca').trim(), 'm.txt');
			}));

		it('gdy commity są po obu stronach, pyta, jak je połączyć', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'z.txt', 'z\n');
				commit(repository, 'n.txt', 'n\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit do wysłania');
				await app.press(run('git push'), 'Try running "Pull" first');
				await app.press(KEY.escape, hasNot(app, 'Try running'));
				await app.press(run('git fetch'), statusShows(app, '↻ 1↓ 1↑'), 'po pobraniu widać, że trzeba połączyć');
				await app.press(run('git pull'), 'have new commits');
				await app.press(KEY.tab + KEY.enter, 'Pulled from origin/main');
				assert.deepEqual(repository.git('log', '--format=%s').trim().split('\n'), ['n.txt', 'zdalny', 'Początek']);
			}));

		it('pytanie zadane w tle czeka, aż użytkownik odpowie na poprzednie', async () => {
			const ssh = createScript('ssh', 'while [ ! -e "$0.dalej" ]; do sleep 0.05; done\nexec git-upload-pack "$(cat "$0.adres")"');
			await withRepository(async (app, repository, fixture) => {
				fs.writeFileSync(`${ssh.file}.adres`, addRemote(repository, fixture));
				pushFromElsewhere(repository, fixture, 'z.txt', 'z\n');
				commit(repository, 'n.txt', 'n\n');
				repository.git('config', 'core.sshCommand', ssh.file);
				repository.git('config', 'ssh.variant', 'ssh');
				repository.git('remote', 'set-url', 'origin', 'git@serwer:x.git');
				repository.write('a.txt', 'zmiana\n');
				await app.until(statusShows(app, '↻ 0↓ 1↑'), 'commit do wysłania');
				await app.press(OPEN_GIT, shows(app, ['⌄ Changes 1', 'a.txt M']), 'lista zmian');
				await app.press(run('git pull'), statusShows(app, 'Syncing...'), 'trwa pobieranie');
				await app.press(KEY.backspace, "discard changes in 'a.txt'?");
				fs.writeFileSync(`${ssh.file}.dalej`, '');
				await app.until(statusShows(app, '↻ Syncing...'), 'pytanie w tle');
				await stopsDrawing(app);
				assert.match(text(app), /discard changes in 'a\.txt'\?/);
				await app.press(KEY.enter, 'have new commits');
				// Następne pytanie pojawia się od razu, a zmiany Git odrzuca jeszcze w tle.
				await app.until(hasNot(app, 'a.txt'), 'zmiany odrzucone');
				assert.deepEqual(repository.status(), []);
				await app.press(KEY.enter, 'Pulled from origin/main');
			}).finally(ssh.remove);
		});

		it('konflikt w rebase rozwiązuje się na liście zmian', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'a.txt', 'z serwera\n');
				commit(repository, 'a.txt', 'moje\n', 'Mój commit');
				await app.press(OPEN_GIT, 'Message (');
				await app.press(run('git pull (rebase)'), 'There are merge conflicts');
				await app.until(statusShows(app, '(Rebasing)'), 'rebase w toku');
				await app.until(shows(app, ['⌄ Merge Changes 1', 'a.txt !']), 'konflikt na liście');
				repository.write('a.txt', 'razem\n');
				await app.press(KEY.tab.repeat(2) + '+', shows(app, ['⌄ Staged Changes 1', 'a.txt M']), 'konflikt rozwiązany');
				await app.press(KEY.shiftTab, '[✓ Continue]');
				await app.press(KEY.enter, 'Rebase completed');
				await app.until(statusShows(app, /⎇ main .*↻ 0↓ 1↑/), 'z powrotem na gałęzi');
				assert.deepEqual(repository.git('log', '--format=%s').trim().split('\n'), ['Mój commit', 'zdalny', 'Początek']);
			}));

		it('z rozpoczętego scalania można zrezygnować', () =>
			withRepository(async (app, repository, fixture) => {
				addRemote(repository, fixture);
				pushFromElsewhere(repository, fixture, 'a.txt', 'z serwera\n');
				commit(repository, 'a.txt', 'moje\n');
				await app.until(statusShows(app, '⎇ main'), 'gałąź');
				await app.press(KEY.f1 + 'git abort merge', 'similar commands');
				assert.doesNotMatch(text(app), /│ Git: Abort/, 'nie ma czego przerywać');
				await app.press(KEY.escape, hasNot(app, 'similar commands'));
				await app.press(run('git pull'), 'have new commits');
				await app.press(KEY.enter, 'merge conflicts');
				await app.until(statusShows(app, '(Merging)'), 'scalanie w toku');
				await app.press(run('git abort merge'), () => !app.status.includes('Merging'), 'scalanie przerwane');
				assert.equal(repository.read('a.txt'), 'moje\n');
			}));
	});

	describe('hasła', () => {
		const PASSWORD = 'tajne ą"$(x)';
		const withPassword = (run: (app: App, repository: TestRepository, fixture: Fixture) => Promise<void>): Promise<void> =>
			withRepository(async (app, repository, fixture) => {
				const remote = await serveRepository(addRemote(repository, fixture), { user: 'ja', password: PASSWORD });
				repository.git('remote', 'set-url', 'origin', remote.url);
				try {
					await app.until(statusShows(app, '↻'), 'połączona gałąź');
					await run(app, repository, fixture);
				} finally {
					remote.close();
				}
			});

		it('pyta w oknie, a hasła nie pokazuje ani nie kopiuje', () =>
			withPassword(async (app, _repository, fixture) => {
				await app.press(run('git fetch'), /Username for 'http:\/\/127/);
				await app.press('ja', /│ ja /);
				await app.press(KEY.enter, /Password for 'http:\/\/ja@127/);
				await app.press(PASSWORD.slice(0, -1), new RegExp(`│ ${'•'.repeat(PASSWORD.length - 1)} `));
				// Ani kopiowanie, ani wycinanie nie może wynieść hasła do schowka.
				app.send(KEY.ctrl('a'), KEY.ctrl('c'), KEY.ctrl('x'), KEY.end);
				await app.press(PASSWORD.slice(-1), new RegExp(`│ ${'•'.repeat(PASSWORD.length)} `));
				await app.press(KEY.enter, 'Fetched the latest commits');
				assert.deepEqual(copied(app), []);
				assert.doesNotMatch(app.output, /tajne/);
				// W następnym oknie nie da się go odzyskać cofaniem.
				await app.press(KEY.ctrl('p') + KEY.ctrl('z'), 'Search files by name');
				assert.doesNotMatch(app.output, /tajne/);
				for (const log of fs.readdirSync(path.join(fixture.data, 'logs'))) {
					assert.doesNotMatch(fs.readFileSync(path.join(fixture.data, 'logs', log), 'utf8'), /tajne/);
				}
			}));

		it('Escape przerywa bez komunikatu o błędzie, a kliknięcie obok nie zamyka pytania', () =>
			withPassword(async app => {
				await app.press(run('git fetch'), 'Username for');
				await app.until(statusShows(app, 'Syncing...'), 'trwa pobieranie');
				await app.press(MOUSE.click({ x: 60, y: 20 }) + 'x', /│ x /);
				await app.press(KEY.escape, hasNot(app, 'Username for'));
				await app.until(() => !app.status.includes('Syncing'), 'koniec pobierania');
				await stopsDrawing(app);
				assert.doesNotMatch(text(app), /⊗|Canceled/);
			}));

		it('z nieznanym serwerem SSH łączy się dopiero po wybraniu „yes”', async () => {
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
				await app.until(statusShows(app, '↻'), 'połączona gałąź');
				const ask = run('git fetch');
				await app.press(ask, 'key fingerprint is SHA256:abc.');
				assert.match(text(app), /Are you sure you want to continue connecting\?/);
				// Enter wciśnięty przypadkiem oznacza odmowę.
				await app.press(KEY.enter, hasNot(app, 'fingerprint'));
				await app.until(() => !app.status.includes('Syncing'), 'przerwane');
				assert.doesNotMatch(text(app), /Fetched/);
				await app.press(ask, 'key fingerprint is SHA256:abc.');
				await app.press(KEY.down + KEY.enter, 'Fetched the latest commits');
			}).finally(ssh.remove);
		});
	});

	it('znaki sterujące w nazwie gałęzi i w pytaniu serwera nie trafiają do terminala', async () => {
		const ssh = createScript('ssh', `"$SSH_ASKPASS" "$(printf 'zle\\033]0;tytul\\007 pytanie')"; exit 255`);
		await withRepository(async (app, repository) => {
			repository.git('remote', 'add', 'origin', 'git@serwer:x.git');
			repository.git('config', 'core.sshCommand', ssh.file);
			await app.until(statusShows(app, 'Publish'), 'gałąź do wysłania');
			await app.press(run('git fetch'), /zle.*pytanie/);
			assert.ok(!app.output.includes('\x1b]0;tytul'));
		}).finally(ssh.remove);
	});

	it('mieści się w oknie 80×24, a długa nazwa gałęzi się skraca', () =>
		withRepository(
			async app => {
				await app.until(statusShows(app, /⎇ bardzo-dluga-nazwa.*…/), 'skrócona gałąź');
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
