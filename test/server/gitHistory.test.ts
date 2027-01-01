import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { GitCommit, GitHistoryScope } from '../../src/shared/protocol.js';
import { createScript } from '../gitRepository.js';
import { branch, GitServer, remoteBranch, tag, type Workspace } from './gitHarness.js';

describe('commit history', () => {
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
	/** The branch `inna` with its own commit, merged into `main` with a separate commit. */
	const mergeOther = (): string => {
		work.repository.git('checkout', '-q', '-b', 'inna');
		work.commit('inny.txt', 'z innej\n', 'na innej');
		work.repository.git('checkout', '-q', 'main');
		work.commit('main.txt', 'z main\n', 'na main');
		work.repository.git('merge', '-q', '--no-ff', '-m', 'scalenie', 'inna');
		return id();
	};
	/** The branches `inna` and `main` change the same line. */
	const conflict = (): string => {
		work.repository.git('checkout', '-q', '-b', 'inna');
		work.commit('a.txt', 'z innej\n', 'na innej');
		work.repository.git('checkout', '-q', 'main');
		work.commit('a.txt', 'z main\n', 'na main');
		return id('inna');
	};

	describe('list', () => {
		it('gives the author, date, message, parents and names next to a commit', async () => {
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

		it('by default covers the current branch and its counterpart on the server', async () => {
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

		it('works without a branch, without commits and with a tag that does not point to a commit', async () => {
			work.repository.git('tag', 'plik', 'HEAD:a.txt');
			work.repository.git('checkout', '-q', '--detach');
			work.commit('n.txt', 'n\n', 'bez gałęzi');
			assert.deepEqual(await subjects(), ['bez gałęzi', 'Początek']);
			assert.deepEqual(await subjects('all'), ['bez gałęzi', 'Początek']);
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			assert.deepEqual(await subjects(), []);
		});

		it('says that there are more older commits', async () => {
			work.commit('b.txt', '2\n');
			work.commit('b.txt', '3\n');
			const ask = async (limit: number): Promise<[number, boolean]> => {
				const { commits, isIncomplete } = await work.run('history', { scope: 'auto', limit });
				return [commits.length, isIncomplete];
			};
			assert.deepEqual(await ask(2), [2, true]);
			assert.deepEqual(await ask(3), [3, false]);
		});

		it('the repository state changes together with every branch and tag', async () => {
			const version = async (): Promise<string> => {
				const status = await work.run('status', {});
				assert.ok(status.kind === 'ready');
				return status.refsVersion;
			};
			const versions = [await version()];
			assert.equal(await version(), versions[0], 'without changes it is the same');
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

	describe('comparison', () => {
		const compare = async (original: string | undefined, modified: string): Promise<string[]> =>
			(await work.run('compare', { original, modified })).changes.map(
				({ type, path, originalPath }) => `${type} ${originalPath ? `${originalPath} → ` : ''}${path}`,
			);

		it('gives added, changed, deleted and moved files', async () => {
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

		it('in the first commit all files are added', async () => {
			assert.deepEqual(await compare(undefined, id()), ['added a.txt', 'added b.txt']);
		});

		it('reads a file in the version from a commit', async () => {
			const first = id();
			work.commit('a.txt', 'nowe\n');
			const content = async (commit: string, path = 'a.txt'): Promise<string | undefined> =>
				(await work.run('content', { path, version: { commit } }))?.buffer.toString();
			assert.equal(await content(first), 'jeden\ndwa\ntrzy\n');
			assert.equal(await content(id()), 'nowe\n');
			assert.equal(await content(first, 'nie-ma.txt'), undefined);
		});
	});

	it('the history of a file reaches back before its rename', async () => {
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

	describe('revert and cherry-pick', () => {
		const revert = (commit: string, evenIfMerge = false): Promise<unknown> => work.run('revert', { commit, evenIfMerge });
		const cherryPick = (commit: string, evenIfMerge = false): Promise<unknown> => work.run('cherryPick', { commit, evenIfMerge });

		it('revert creates a commit that reverses the changes', async () => {
			work.commit('a.txt', 'zmienione\n', 'do odwrócenia');
			work.commit('b.txt', 'zostaje\n', 'następny');
			assert.equal(await revert(id('HEAD~')), 'done');
			assert.deepEqual([work.repository.read('a.txt'), work.repository.read('b.txt')], ['jeden\ndwa\ntrzy\n', 'zostaje\n']);
			assert.deepEqual(work.subjects(), ['Revert "do odwrócenia"', 'następny', 'do odwrócenia', 'Początek']);
		});

		it('cherry-pick copies a commit from another branch together with its author', async () => {
			work.repository.git('checkout', '-q', '-b', 'inna');
			work.repository.write('n.txt', 'n\n');
			work.repository.git('add', '-A');
			work.repository.git('commit', '-qm', 'z innej', '--author', 'Ktoś <ktos@example.com>');
			work.repository.git('checkout', '-q', 'main');
			assert.equal(await cherryPick(id('inna').slice(0, 8)), 'done');
			assert.equal(work.repository.git('log', '-1', '--format=%an: %s').trim(), 'Ktoś: z innej');
			assert.equal(work.current(), 'main');
		});

		it('a merge commit requires approval and covers everything it brought in', async () => {
			const merge = mergeOther();
			assert.equal(await revert(merge), 'merge');
			assert.equal(fs.existsSync(work.file('inny.txt')), true, 'without approval nothing changes');
			assert.equal(await revert(merge, true), 'done');
			assert.deepEqual([fs.existsSync(work.file('inny.txt')), fs.existsSync(work.file('main.txt'))], [false, true]);

			work.repository.git('checkout', '-q', '-b', 'trzecia', 'main~2');
			assert.equal(await cherryPick(merge), 'merge');
			assert.equal(await cherryPick(merge, true), 'done');
			assert.deepEqual([fs.existsSync(work.file('inny.txt')), work.subjects()[0]], [true, 'scalenie']);
		});

		it('a conflict can be resolved and finished with the message from the commit', async () => {
			await assert.rejects(cherryPick(conflict()), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'cherryPick');
			await assert.rejects(work.run('continueOperation', {}), /unmerged files|unresolved conflict/);
			work.repository.write('a.txt', 'razem\n');
			await work.run('stage', { paths: ['a.txt'] });
			await work.run('continueOperation', {});
			assert.equal((await work.head()).operation, undefined);
			assert.equal(work.repository.git('log', '-1', '--format=%B').trim(), 'na innej');
		});

		it('a conflict while reverting can be aborted', async () => {
			work.commit('a.txt', 'druga\n', 'druga');
			work.commit('a.txt', 'trzecia\n', 'trzecia');
			await assert.rejects(revert(id('HEAD~')), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'revert');
			await work.run('abort', {});
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'trzecia\n']);
		});

		it('when there is nothing to change, says so and leaves nothing in progress', async () => {
			work.commit('b.txt', 'x\n', 'zmiana');
			const change = id();
			await assert.rejects(cherryPick(change), /already present in the current branch/);
			assert.equal((await work.head()).operation, undefined);
			await revert(change);
			await assert.rejects(revert(change), /no longer in the current branch/);
			work.repository.write('a.txt', 'niezatwierdzone\n');
			await assert.rejects(revert(change), /no longer in the current branch/, 'also with other changes in the files');
			assert.equal((await work.head()).operation, undefined);
			assert.equal(work.repository.read('a.txt'), 'niezatwierdzone\n');
		});

		it('a conflict resolved without any change ends the operation', async () => {
			await assert.rejects(cherryPick(conflict()), /There are merge conflicts/);
			work.repository.write('a.txt', 'z main\n');
			await work.run('stage', { paths: ['a.txt'] });
			await assert.rejects(work.run('continueOperation', {}), /already present/);
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'z main\n']);
		});

		it('does not overwrite uncommitted changes', async () => {
			work.commit('a.txt', 'druga\n', 'druga');
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(revert(id()), /would be overwritten/);
			assert.deepEqual([work.repository.read('a.txt'), (await work.head()).operation], ['moje\n', undefined]);
		});

		it('hooks get ordinary name patterns', async () => {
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

	describe('reset and undo', () => {
		const reset = (commit: string, keepChanges: boolean): Promise<void> => work.run('reset', { commit, keepChanges });

		it('reset leaves the changes from the skipped commits or removes them', async () => {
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

		it('reset does not touch uncommitted changes', async () => {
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

		it('undoes the last commit and returns its message', async () => {
			work.commit('n.txt', 'n\n', 'Temat\n\nTreść');
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: false }), { message: 'Temat\n\nTreść' });
			assert.deepEqual([work.subjects(), work.repository.status()], [['Początek'], ['A  n.txt']]);
		});

		it('undoes the first commit, and in an empty repository says that there is nothing to undo', async () => {
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: false }), { message: 'Początek' });
			assert.deepEqual(work.repository.status(), ['A  a.txt', 'A  b.txt']);
			await assert.rejects(work.run('undoCommit', { evenIfMerge: false }), /doesn't point to any commit/);
		});

		it('undoing a merge requires approval', async () => {
			const merge = mergeOther();
			assert.equal(await work.run('undoCommit', { evenIfMerge: false }), 'merge');
			assert.equal(id(), merge);
			assert.deepEqual(await work.run('undoCommit', { evenIfMerge: true }), { message: 'scalenie' });
			assert.deepEqual([work.subjects()[0], work.repository.status()], ['na main', ['A  inny.txt']]);
		});
	});

	it('does not open an editor when the settings demand a message for every tag', async () => {
		const editor = createScript('editor', 'sleep 60');
		try {
			work.repository.git('config', 'core.editor', editor.file);
			work.repository.git('config', 'tag.gpgSign', 'true');
			await assert.rejects(work.run('createTag', { name: 'v1', message: undefined, commit: undefined }), /a signed tag needs a message/);
		} finally {
			editor.remove();
		}
	});

	it('creates a tag with and without a message, and a branch and checkout work from the chosen commit', async () => {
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

	it('does not touch an untrusted repository', async () => {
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

	describe('rejects invalid commands', () => {
		const cases: [string, Parameters<Workspace['run']>[0], object][] = [
			['option in place of a commit', 'revert', { commit: '--abort' }],
			['name in place of a commit', 'cherryPick', { commit: 'main' }],
			['expression in place of a commit', 'reset', { commit: 'HEAD~1' }],
			['identifier too short', 'reset', { commit: 'abc' }],
			['identifier too long', 'reset', { commit: 'a'.repeat(65) }],
			['option in a comparison', 'compare', { original: '--output=x', modified: 'abcdef' }],
			['first commit with an abbreviated identifier', 'compare', { modified: 'abcdef' }],
			['option in a file version', 'content', { path: 'a.txt', version: { commit: '--help' } }],
			['`null` in a file version', 'content', { path: 'a.txt', version: null }],
			['expression when creating a branch', 'checkout', { ref: { type: 'commit', name: '@{-1}' }, localChanges: 'keep' }],
			['path outside the repository', 'fileHistory', { path: '../x', limit: 1 }],
			['unknown history scope', 'history', { scope: 'some', limit: 1 }],
			['option in the history scope', 'history', { scope: { type: 'branch', name: '--all' }, limit: 1 }],
			['negative number of commits', 'history', { scope: 'auto', limit: -1 }],
			['number of commits too large', 'history', { scope: 'auto', limit: 1_000_000 }],
			['option in a tag name', 'createTag', { name: '-d' }],
			['tag message made of spaces alone', 'createTag', { name: 'v1', message: ' ' }],
		];
		for (const [name, command, args] of cases) {
			it(name, () => assert.rejects(work.run(command, args as never)));
		}
	});
});
