import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { GitCommit, GitHistoryScope } from '../../src/shared/protocol.js';
import { createScript } from '../gitRepository.js';
import { branch, GitServer, remoteBranch, tag, type Workspace } from './gitHarness.js';

describe('historia commitów', () => {
	let server: GitServer, work: Workspace;
	before(async () => {
		server = await GitServer.start();
	});
	after(() => server.stop());
	beforeEach(async () => {
		work = await server.create();
	});

	const id = (revision = 'HEAD'): string => work.repository.git('rev-parse', revision).trim();
	const history = async (scope: GitHistoryScope = 'auto', limit = 50): Promise<readonly GitCommit[]> =>
		(await work.run('history', { scope, limit })).commits;
	const subjects = async (scope?: GitHistoryScope): Promise<string[]> => (await history(scope)).map(({ message }) => message);
	/** Gałąź `inna` z własnym commitem, scalona do `main` osobnym commitem. */
	const mergeOther = (): string => {
		work.repository.git('checkout', '-q', '-b', 'inna');
		work.commit('inny.txt', 'z innej\n', 'na innej');
		work.repository.git('checkout', '-q', 'main');
		work.commit('main.txt', 'z main\n', 'na main');
		work.repository.git('merge', '-q', '--no-ff', '-m', 'scalenie', 'inna');
		return id();
	};
	/** Gałąź `inna` i `main` zmieniają ten sam wiersz. */
	const conflict = (): string => {
		work.repository.git('checkout', '-q', '-b', 'inna');
		work.commit('a.txt', 'z innej\n', 'na innej');
		work.repository.git('checkout', '-q', 'main');
		work.commit('a.txt', 'z main\n', 'na main');
		return id('inna');
	};

	describe('lista', () => {
		it('podaje autora, datę, opis, rodziców i nazwy przy commicie', async () => {
			work.repository.git('tag', 'v1');
			work.repository.write('b.txt', 'nowy\n');
			work.repository.git('commit', '-qam', 'Temat\n\nTreść\nw dwóch wierszach', '--date', '2026-01-02T03:04:05Z');
			const [last, first] = await history();
			assert.deepEqual(last, {
				id: id(),
				parents: [id('HEAD~')],
				message: 'Temat\n\nTreść\nw dwóch wierszach',
				author: 'Tester',
				date: Date.parse('2026-01-02T03:04:05Z'),
				refs: [branch('main')],
			});
			assert.deepEqual([first?.parents, first?.refs], [[], [tag('v1')]]);
		});

		it('domyślnie obejmuje bieżącą gałąź i jej odpowiednik na serwerze', async () => {
			const remote = work.addRemote();
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.repository.git('fetch', '-q');
			work.commit('n.txt', 'n\n', 'tutaj');
			work.repository.git('branch', 'niewidoczna');
			work.repository.git('checkout', '-q', 'niewidoczna');
			work.commit('x.txt', 'x\n', 'gdzie indziej');
			work.repository.git('checkout', '-q', 'main');
			assert.deepEqual((await subjects()).sort(), ['Początek', 'tutaj', 'zdalny z.txt']);
			assert.deepEqual((await subjects('all')).sort(), ['Początek', 'gdzie indziej', 'tutaj', 'zdalny z.txt']);
			assert.deepEqual(await subjects(remoteBranch('origin/main')), ['zdalny z.txt', 'Początek']);
			assert.deepEqual(await subjects(branch('niewidoczna')), ['gdzie indziej', 'tutaj', 'Początek']);
			await assert.rejects(subjects(branch('nie-ma')), /Git: /);
		});

		it('działa bez gałęzi, bez commitów i z tagiem, który nie wskazuje commita', async () => {
			work.repository.git('tag', 'plik', 'HEAD:a.txt');
			work.repository.git('checkout', '-q', '--detach');
			work.commit('n.txt', 'n\n', 'bez gałęzi');
			assert.deepEqual(await subjects(), ['bez gałęzi', 'Początek']);
			assert.deepEqual(await subjects('all'), ['bez gałęzi', 'Początek']);
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			assert.deepEqual(await subjects(), []);
		});

		it('mówi, że starszych commitów jest więcej', async () => {
			work.commit('b.txt', '2\n');
			work.commit('b.txt', '3\n');
			const ask = async (limit: number): Promise<[number, boolean]> => {
				const { commits, isIncomplete } = await work.run('history', { scope: 'auto', limit });
				return [commits.length, isIncomplete];
			};
			assert.deepEqual(await ask(2), [2, true]);
			assert.deepEqual(await ask(3), [3, false]);
		});

		it('stan repozytorium zmienia się razem z każdą gałęzią i tagiem', async () => {
			const version = async (): Promise<string> => {
				const status = await work.run('status', {});
				assert.ok(status.kind === 'ready');
				return status.refsVersion;
			};
			const versions = [await version()];
			assert.equal(await version(), versions[0], 'bez zmian jest taki sam');
			work.repository.git('tag', 'v1');
			versions.push(await version());
			work.repository.git('branch', 'nowa');
			versions.push(await version());
			work.repository.git('checkout', '-q', '--detach');
			work.commit('n.txt', 'n\n');
			versions.push(await version());
			assert.equal(new Set(versions).size, versions.length);
		});
	});

	describe('porównanie', () => {
		const compare = async (original: string | undefined, modified: string): Promise<string[]> =>
			(await work.run('compare', { original, modified })).changes.map(
				({ type, path, originalPath }) => `${type} ${originalPath ? `${originalPath} → ` : ''}${path}`,
			);

		it('podaje dodane, zmienione, usunięte i przeniesione pliki', async () => {
			const before = id();
			fs.mkdirSync(work.file('kat'));
			work.repository.git('mv', 'a.txt', 'kat/żółw.txt');
			fs.rmSync(work.file('b.txt'));
			work.commit('n.txt', 'n\n');
			assert.deepEqual((await compare(before, id())).sort(), ['added n.txt', 'deleted b.txt', 'renamed a.txt → kat/żółw.txt']);
			work.commit('n.txt', 'inne\n');
			assert.deepEqual(await compare(id('HEAD~'), id()), ['modified n.txt']);
			assert.deepEqual(await compare(id(), id()), []);
		});

		it('w pierwszym commicie wszystkie pliki są dodane', async () => {
			assert.deepEqual(await compare(undefined, id()), ['added a.txt', 'added b.txt']);
		});

		it('czyta plik w wersji z commita', async () => {
			const first = id();
			work.commit('a.txt', 'nowe\n');
			const content = async (commit: string, path = 'a.txt'): Promise<string | undefined> =>
				(await work.run('content', { path, version: { commit } }))?.buffer.toString();
			assert.equal(await content(first), 'jeden\ndwa\ntrzy\n');
			assert.equal(await content(id()), 'nowe\n');
			assert.equal(await content(first, 'nie-ma.txt'), undefined);
		});
	});

	it('historia pliku sięga przed zmianę jego nazwy', async () => {
		work.commit('b.txt', 'drugi\ntrzeci\n', 'zmiana b');
		work.commit('a.txt', 'nie dotyczy\n', 'zmiana a');
		work.repository.git('mv', 'b.txt', 'c.txt');
		work.repository.git('commit', '-qm', 'nowa nazwa');
		const { commits, isIncomplete } = await work.run('fileHistory', { path: 'c.txt', limit: 50 });
		assert.deepEqual(
			commits.map(({ message, path }) => `${message}: ${path}`),
			['nowa nazwa: c.txt', 'zmiana b: b.txt', 'Początek: b.txt'],
		);
		assert.equal(isIncomplete, false);
		assert.equal((await work.run('fileHistory', { path: 'c.txt', limit: 1 })).isIncomplete, true);
		assert.deepEqual((await work.run('fileHistory', { path: 'nie-ma.txt', limit: 50 })).commits, []);
	});

	describe('revert i cherry-pick', () => {
		const revert = (commit: string, evenIfMerge = false): Promise<unknown> => work.run('revert', { commit, evenIfMerge });
		const cherryPick = (commit: string, evenIfMerge = false): Promise<unknown> => work.run('cherryPick', { commit, evenIfMerge });

		it('revert tworzy commit, który odwraca zmiany', async () => {
			work.commit('a.txt', 'zmienione\n', 'do odwrócenia');
			work.commit('b.txt', 'zostaje\n', 'następny');
			assert.equal(await revert(id('HEAD~')), 'done');
			assert.deepEqual([work.repository.read('a.txt'), work.repository.read('b.txt')], ['jeden\ndwa\ntrzy\n', 'zostaje\n']);
			assert.deepEqual(work.subjects(), ['Revert "do odwrócenia"', 'następny', 'do odwrócenia', 'Początek']);
		});

		it('cherry-pick kopiuje commit z innej gałęzi razem z autorem', async () => {
			work.repository.git('checkout', '-q', '-b', 'inna');
			work.repository.write('n.txt', 'n\n');
			work.repository.git('add', '-A');
			work.repository.git('commit', '-qm', 'z innej', '--author', 'Ktoś <ktos@example.com>');
			work.repository.git('checkout', '-q', 'main');
			assert.equal(await cherryPick(id('inna').slice(0, 8)), 'done');
			assert.equal(work.repository.git('log', '-1', '--format=%an: %s').trim(), 'Ktoś: z innej');
			assert.equal(work.current(), 'main');
		});

		it('commit scalający wymaga zgody i obejmuje wszystko, co wniósł', async () => {
			const merge = mergeOther();
			assert.equal(await revert(merge), 'merge');
			assert.equal(fs.existsSync(work.file('inny.txt')), true, 'bez zgody nic się nie zmienia');
			assert.equal(await revert(merge, true), 'done');
			assert.deepEqual([fs.existsSync(work.file('inny.txt')), fs.existsSync(work.file('main.txt'))], [false, true]);

			work.repository.git('checkout', '-q', '-b', 'trzecia', 'main~2');
			assert.equal(await cherryPick(merge), 'merge');
			assert.equal(await cherryPick(merge, true), 'done');
			assert.deepEqual([fs.existsSync(work.file('inny.txt')), work.subjects()[0]], [true, 'scalenie']);
		});

		it('konflikt można rozwiązać i dokończyć z opisem z commita', async () => {
			await assert.rejects(cherryPick(conflict()), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'cherryPick');
			await assert.rejects(work.run('continueOperation', {}), /unmerged files|unresolved conflict/);
			work.repository.write('a.txt', 'razem\n');
			await work.run('stage', { paths: ['a.txt'] });
			await work.run('continueOperation', {});
			assert.equal((await work.head()).operation, undefined);
			assert.equal(work.repository.git('log', '-1', '--format=%B').trim(), 'na innej');
		});

		it('konflikt przy odwracaniu można przerwać', async () => {
			work.commit('a.txt', 'druga\n', 'druga');
			work.commit('a.txt', 'trzecia\n', 'trzecia');
			await assert.rejects(revert(id('HEAD~')), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'revert');
			await work.run('abort', {});
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'trzecia\n']);
		});

		it('gdy nie ma czego zmieniać, mówi to i niczego nie zostawia w toku', async () => {
			work.commit('b.txt', 'x\n', 'zmiana');
			const change = id();
			await assert.rejects(cherryPick(change), /already present in the current branch/);
			assert.equal((await work.head()).operation, undefined);
			await revert(change);
			await assert.rejects(revert(change), /no longer in the current branch/);
			work.repository.write('a.txt', 'niezatwierdzone\n');
			await assert.rejects(revert(change), /no longer in the current branch/, 'także z innymi zmianami w plikach');
			assert.equal((await work.head()).operation, undefined);
			assert.equal(work.repository.read('a.txt'), 'niezatwierdzone\n');
		});

		it('konflikt rozwiązany bez żadnej zmiany kończy działanie', async () => {
			await assert.rejects(cherryPick(conflict()), /There are merge conflicts/);
			work.repository.write('a.txt', 'z main\n');
			await work.run('stage', { paths: ['a.txt'] });
			await assert.rejects(work.run('continueOperation', {}), /already present/);
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'z main\n']);
		});

		it('nie nadpisuje niezatwierdzonych zmian', async () => {
			work.commit('a.txt', 'druga\n', 'druga');
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(revert(id()), /would be overwritten/);
			assert.deepEqual([work.repository.read('a.txt'), (await work.head()).operation], ['moje\n', undefined]);
		});

		it('zaczepy dostają zwykłe wzorce nazw', async () => {
			const hook = createScript('post-commit', 'git ls-files "*.txt" > "$0.wynik"');
			try {
				work.commit('n.txt', 'n\n');
				work.repository.git('config', 'core.hooksPath', hook.folder);
				await revert(id());
				assert.equal(fs.readFileSync(`${hook.file}.wynik`, 'utf8'), 'a.txt\nb.txt\n');
			} finally {
				hook.remove();
			}
		});
	});

	describe('reset i cofanie', () => {
		const reset = (commit: string, keepChanges: boolean): Promise<void> => work.run('reset', { commit, keepChanges });

		it('reset zostawia zmiany z pominiętych commitów albo je usuwa', async () => {
			const first = id();
			work.commit('a.txt', 'druga\n', 'druga');
			work.commit('n.txt', 'n\n', 'trzecia');
			const last = id();
			await reset(first, true);
			assert.deepEqual([id(), work.repository.status()], [first, ['M  a.txt', 'A  n.txt']]);
			work.repository.git('reset', '-q', '--hard', last);
			await reset(first, false);
			assert.deepEqual([id(), work.repository.status(), work.current()], [first, [], 'main']);
		});

		it('reset nie rusza niezatwierdzonych zmian', async () => {
			const first = id();
			work.commit('a.txt', 'druga\n', 'druga');
			work.repository.write('b.txt', 'moje\n');
			await reset(first, false);
			assert.deepEqual([id(), work.repository.read('b.txt')], [first, 'moje\n']);

			work.commit('a.txt', 'druga\n', 'druga');
			const last = id();
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(reset(first, false), /uncommitted changes would be lost/);
			assert.deepEqual([id(), work.repository.read('a.txt')], [last, 'moje\n']);
		});

		it('cofa ostatni commit i oddaje jego opis', async () => {
			work.commit('n.txt', 'n\n', 'Temat\n\nTreść');
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: false }), { message: 'Temat\n\nTreść' });
			assert.deepEqual([work.subjects(), work.repository.status()], [['Początek'], ['A  n.txt']]);
		});

		it('cofa pierwszy commit, a w pustym repozytorium mówi, że nie ma czego', async () => {
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: false }), { message: 'Początek' });
			assert.deepEqual(work.repository.status(), ['A  a.txt', 'A  b.txt']);
			await assert.rejects(work.run('undoCommit', { evenIfMerge: false }), /doesn't point to any commit/);
		});

		it('cofnięcie scalenia wymaga zgody', async () => {
			const merge = mergeOther();
			assert.equal(await work.run('undoCommit', { evenIfMerge: false }), 'merge');
			assert.equal(id(), merge);
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: true }), { message: 'scalenie' });
			assert.deepEqual([work.subjects()[0], work.repository.status()], ['na main', ['A  inny.txt']]);
		});
	});

	it('tworzy tag z opisem i bez, a gałąź i przejście działają od wybranego commita', async () => {
		const first = id();
		work.commit('n.txt', 'n\n');
		await work.run('createTag', { name: 'v1', message: undefined, commit: first });
		await work.run('createTag', { name: 'v2', message: '-opis', commit: undefined });
		assert.deepEqual([id('v1'), id('v2^{commit}'), work.repository.git('cat-file', '-t', 'v2').trim()], [first, id(), 'tag']);
		assert.match(work.repository.git('tag', '-n', '-l', 'v2'), /-opis/);
		await assert.rejects(work.run('createTag', { name: 'v1', message: undefined, commit: undefined }), /already exists/);

		await work.run('checkout', { ref: { type: 'commit', name: first }, newBranch: 'od-pierwszego', localChanges: 'keep' });
		assert.deepEqual([work.current(), id()], ['od-pierwszego', first]);
		await work.run('checkout', { ref: { type: 'commit', name: id('main') }, newBranch: undefined, localChanges: 'keep' });
		assert.deepEqual([work.current(), id()], ['HEAD', id('main')]);
	});

	it('niezaufanego repozytorium nie dotyka', async () => {
		const trusted = `${server.root}/data/trusted-folders.json`,
			saved = fs.readFileSync(trusted);
		fs.rmSync(trusted);
		const commit = id();
		const refused = [
			work.run('history', { scope: 'auto', limit: 1 }),
			work.run('fileHistory', { path: 'a.txt', limit: 1 }),
			work.run('compare', { original: undefined, modified: commit }),
			work.run('content', { path: 'a.txt', version: { commit } }),
			work.run('revert', { commit, evenIfMerge: false }),
			work.run('cherryPick', { commit, evenIfMerge: false }),
			work.run('reset', { commit, keepChanges: false }),
			work.run('undoCommit', { evenIfMerge: true }),
			work.run('createTag', { name: 'v1', message: undefined, commit }),
		];
		for (const result of await Promise.allSettled(refused)) {
			assert.match(String(result.status === 'rejected' && result.reason), /not trusted/);
		}
		fs.writeFileSync(trusted, saved, { mode: 0o600 });
	});

	describe('odrzuca niepoprawne polecenia', () => {
		const cases: [string, Parameters<Workspace['run']>[0], object][] = [
			['opcja w miejscu commita', 'revert', { commit: '--abort' }],
			['nazwa w miejscu commita', 'cherryPick', { commit: 'main' }],
			['wyrażenie w miejscu commita', 'reset', { commit: 'HEAD~1' }],
			['za krótki identyfikator', 'reset', { commit: 'abc' }],
			['za długi identyfikator', 'reset', { commit: 'a'.repeat(65) }],
			['opcja w porównaniu', 'compare', { original: '--output=x', modified: 'abcdef' }],
			['pierwszy commit ze skróconym identyfikatorem', 'compare', { modified: 'abcdef' }],
			['opcja w wersji pliku', 'content', { path: 'a.txt', version: { commit: '--help' } }],
			['`null` w wersji pliku', 'content', { path: 'a.txt', version: null }],
			['wyrażenie przy tworzeniu gałęzi', 'checkout', { ref: { type: 'commit', name: '@{-1}' }, localChanges: 'keep' }],
			['ścieżka poza repozytorium', 'fileHistory', { path: '../x', limit: 1 }],
			['nieznany zakres historii', 'history', { scope: 'some', limit: 1 }],
			['opcja w zakresie historii', 'history', { scope: { type: 'branch', name: '--all' }, limit: 1 }],
			['ujemna liczba commitów', 'history', { scope: 'auto', limit: -1 }],
			['za duża liczba commitów', 'history', { scope: 'auto', limit: 1_000_000 }],
			['opcja w nazwie tagu', 'createTag', { name: '-d' }],
			['opis tagu z samych odstępów', 'createTag', { name: 'v1', message: ' ' }],
		];
		for (const [name, command, args] of cases) {
			it(name, () => assert.rejects(work.run(command, args as never)));
		}
	});
});
