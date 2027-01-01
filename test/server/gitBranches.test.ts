import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { GitChannelCommands } from '../../src/shared/protocol.js';
import { createScript } from '../gitRepository.js';
import { branch, GitServer, remoteBranch, tag, type Workspace } from './gitHarness.js';

describe('branches and other servers', () => {
	let server: GitServer, work: Workspace;
	before(async () => {
		server = await GitServer.start();
	});
	after(() => server.stop());
	beforeEach(async () => {
		work = await server.create();
	});

	describe('place in the history', () => {
		it('gives the branch, the remote branch connected to it and the difference between them', async () => {
			assert.deepEqual((await work.head()).remotes, []);
			assert.equal((await work.head()).upstream, undefined);
			const remote = work.addRemote();
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			work.commit('m.txt', 'm\n');
			work.repository.git('fetch', '-q');
			const { branch: name, commit, upstream, remotes, tag: tagName } = await work.head();
			assert.deepEqual(
				{ name, commit, upstream, remotes, tagName },
				{
					name: 'main',
					commit: work.repository.git('rev-parse', 'HEAD').trim(),
					upstream: { remote: 'origin', name: 'main', ahead: 2, behind: 1 },
					remotes: [{ name: 'origin', url: remote, isReadOnly: false }],
					tagName: undefined,
				},
			);
		});

		it('without a branch gives the commit and tag', async () => {
			work.repository.git('tag', 'v1');
			work.repository.git('checkout', '-q', '--detach');
			const { branch: name, tag: tagName, commit } = await work.head();
			assert.deepEqual([name, tagName, commit], [undefined, 'v1', work.repository.git('rev-parse', 'HEAD').trim()]);
			work.commit('n.txt', 'n\n');
			assert.equal((await work.head()).tag, undefined);
		});

		it('does not show a password stored in an address', async () => {
			work.repository.git('remote', 'add', 'origin', 'https://ja:tajne@serwer.example/x.git');
			work.repository.git('remote', 'add', 'ssh', 'ssh://git@serwer.example:2222/x.git');
			assert.deepEqual(
				(await work.head()).remotes.map(({ url }) => url),
				['https://ja@serwer.example/x.git', 'ssh://git@serwer.example:2222/x.git'],
			);
		});

		it('in a repository without commits knows the branch name', async () => {
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			const { branch: name, commit, upstream } = await work.head();
			assert.deepEqual([name, commit, upstream], ['pusta', undefined, undefined]);
		});
	});

	it('gives branches and tags, most recently changed first, with the last commit', async () => {
		work.addRemote();
		work.repository.git('remote', 'set-head', 'origin', 'main');
		work.repository.git('tag', '-a', 'v1', '-m', 'opis taga');
		work.repository.git('checkout', '-q', '-b', 'praca/nowa');
		execFileSync('git', ['commit', '-q', '--allow-empty', '-m', 'Nowszy: ą'], {
			cwd: work.folder,
			env: { ...process.env, GIT_COMMITTER_DATE: '2030-01-02T03:04:05Z' },
		});
		const { refs, isIncomplete } = await work.run('refs', {});
		assert.equal(isIncomplete, false);
		assert.deepEqual(refs.map(({ type, name }) => `${type} ${name}`).sort(), [
			'branch main',
			'branch praca/nowa',
			'remoteBranch origin/main',
			'tag v1',
		]);
		assert.deepEqual(refs[0], {
			type: 'branch',
			name: 'praca/nowa',
			commit: work.repository.git('rev-parse', 'HEAD').trim(),
			date: Date.parse('2030-01-02T03:04:05Z'),
			message: 'Nowszy: ą',
		});
	});

	describe('switching', () => {
		it('to a branch, also one named like a folder or a tag', async () => {
			work.commit('docs/x.txt', 'x\n');
			work.repository.git('branch', 'docs');
			work.repository.git('tag', 'docs', 'HEAD~1');
			assert.equal(await work.checkout(branch('docs')), 'done');
			assert.equal((await work.head()).branch, 'docs');
			assert.equal(await work.checkout(tag('docs')), 'done');
			assert.deepEqual([(await work.head()).branch, (await work.head()).tag], [undefined, 'docs']);
		});

		it('from a remote branch creates a local one connected to it, and uses an existing one', async () => {
			const remote = work.addRemote();
			work.pushFromElsewhere(remote, 'z.txt', 'z\n', 'wspolna');
			work.repository.git('fetch', '-q');
			await work.checkout(remoteBranch('origin/wspolna'));
			assert.deepEqual((await work.head()).upstream, { remote: 'origin', name: 'wspolna', ahead: 0, behind: 0 });
			work.repository.git('branch', '-m', 'moja');
			await work.checkout(branch('main'));
			await work.checkout(remoteBranch('origin/wspolna'));
			assert.equal(work.current(), 'moja');
		});

		it('creates a branch here, at another place and in a repository without commits', async () => {
			work.commit('n.txt', 'n\n');
			await work.createBranch('stad');
			assert.deepEqual([work.current(), work.subjects()[0]], ['stad', 'n.txt']);
			work.repository.git('tag', 'v1', 'main~1');
			await work.createBranch('z-taga', tag('v1'));
			assert.deepEqual([work.current(), work.subjects()], ['z-taga', ['Początek']]);
			work.addRemote();
			await work.createBranch('ze-zdalnej', remoteBranch('origin/z-taga'));
			assert.equal((await work.head()).upstream, undefined, "a new branch is not connected, so `push` does not change someone else's");
			await assert.rejects(work.createBranch('main'), /a branch named 'main' already exists/i);
			await assert.rejects(work.createBranch('zła nazwa'), /not a valid branch name/);
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			await work.createBranch('inna-pusta');
			assert.equal((await work.head()).branch, 'inna-pusta');
		});
	});

	describe('a switch that would overwrite changes', () => {
		beforeEach(() => {
			work.repository.git('checkout', '-q', '-b', 'inna');
			work.commit('a.txt', 'JEDEN\ndwa\ntrzy\n');
			work.commit('nowy.txt', 'z gałęzi\n');
			work.repository.git('checkout', '-q', 'main');
			work.repository.write('a.txt', 'jeden\ndwa\nTRZY\n');
			work.repository.write('b.txt', 'wybrany\n');
			work.repository.git('add', 'b.txt');
			work.repository.write('obok.txt', 'nieśledzony\n');
		});
		const DIRTY = [' M a.txt', 'M  b.txt', '?? obok.txt'];

		it("without the user's decision changes nothing", async () => {
			assert.equal(await work.checkout(branch('inna')), 'blocked');
			assert.equal(await work.createBranch('jeszcze', branch('inna')), 'blocked');
			assert.equal(work.current(), 'main');
			assert.deepEqual(work.repository.status(), DIRTY);
		});

		it('stashes changes and then restores them', async () => {
			assert.equal(await work.checkout(branch('inna'), 'stash'), 'done');
			assert.deepEqual([work.current(), work.repository.status()], ['inna', []]);
			await work.checkout(branch('main'));
			await work.run('popStash', {});
			assert.deepEqual(work.repository.status().sort(), [' M a.txt', ' M b.txt', '?? obok.txt']);
			await assert.rejects(work.run('popStash', {}), /There are no stashes in the repository/);
		});

		it('moves changes to the other branch', async () => {
			assert.equal(await work.checkout(branch('inna'), 'migrate'), 'done');
			assert.equal(work.current(), 'inna');
			assert.equal(work.repository.read('a.txt'), 'JEDEN\ndwa\nTRZY\n');
			assert.equal(work.repository.git('stash', 'list'), '');
		});

		it('moved changes may conflict, and then the stashed copy stays', async () => {
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(work.checkout(branch('inna'), 'migrate'), /merge conflicts while applying the stash/);
			assert.match(work.repository.read('a.txt'), /<<<<<<</);
			assert.notEqual(work.repository.git('stash', 'list'), '');
		});

		it('discards changes but does not touch files that are not in the way', async () => {
			assert.equal(await work.checkout(branch('inna'), 'discard'), 'done');
			assert.deepEqual([work.current(), work.repository.status()], ['inna', ['?? obok.txt']]);
		});

		it('a file that Git does not track may be in the way too', async () => {
			work.repository.git('checkout', '-q', '-f', 'main');
			work.repository.write('nowy.txt', 'mój\n');
			assert.equal(await work.checkout(branch('inna')), 'blocked');
			assert.equal(await work.checkout(branch('inna'), 'stash'), 'done');
			assert.equal(work.repository.read('nowy.txt'), 'z gałęzi\n');
		});

		it('when switching is not possible, the stashed changes go back in place', async () => {
			await assert.rejects(work.checkout(branch('nie-ma'), 'stash'));
			assert.deepEqual(work.repository.status(), DIRTY);
			assert.equal(work.repository.git('stash', 'list'), '');
		});

		it('when there is nothing to stash, does not reach for changes stashed earlier', async () => {
			work.repository.git('stash', 'push', '-q', '-u');
			await assert.rejects(work.checkout(branch('inna'), 'migrate'), /no changes to stash/);
			assert.deepEqual([work.current(), work.repository.status()], ['main', []]);
			assert.notEqual(work.repository.git('stash', 'list'), '');
		});
	});

	it('deletes a branch, and requires confirmation when its commits would disappear', async () => {
		work.repository.git('branch', 'zbedna');
		assert.equal(await work.run('deleteBranch', { name: 'zbedna', force: false }), 'done');
		await work.createBranch('praca');
		work.commit('n.txt', 'n\n');
		await work.checkout(branch('main'));
		assert.equal(await work.run('deleteBranch', { name: 'praca', force: false }), 'notMerged');
		assert.equal(await work.run('deleteBranch', { name: 'praca', force: true }), 'done');
		assert.deepEqual(work.repository.git('branch', '--format=%(refname:short)').trim(), 'main');
		await assert.rejects(work.run('deleteBranch', { name: 'main', force: true }), /Git: .*main/);
	});

	describe('pulling', () => {
		let remote: string;
		beforeEach(() => {
			remote = work.addRemote();
		});

		it('`fetch` changes nothing in the files', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			await work.run('fetch', { remote: undefined, all: false });
			assert.deepEqual((await work.head()).upstream, { remote: 'origin', name: 'main', ahead: 0, behind: 1 });
			assert.equal(fs.existsSync(work.file('z.txt')), false);
			const other = work.addRemote('zapas');
			work.pushFromElsewhere(other, 'y.txt', 'y\n');
			await work.run('fetch', { remote: 'zapas', all: false });
			assert.equal(work.subjects('zapas/main')[0], 'zdalny y.txt');
			await work.run('fetch', { remote: undefined, all: true });
		});

		it('`pull` adds commits from the server', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			assert.equal(await work.pull(), 'done');
			assert.equal(work.repository.read('z.txt'), 'z\n');
			assert.equal(await work.pull(), 'done', 'nothing new is not an error');
		});

		it('when there are commits on both sides, asks how to join them', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			assert.equal(await work.pull(), 'diverged');
			assert.deepEqual(work.subjects(), ['n.txt', 'Początek']);
			assert.equal(await work.pull('merge'), 'done');
			assert.equal(work.repository.git('log', '-1', '--format=%P').trim().split(' ').length, 2);
			work.repository.git('reset', '-q', '--hard', 'HEAD^1');
			assert.equal(await work.pull('rebase'), 'done');
			assert.deepEqual(work.subjects(), ['n.txt', 'zdalny z.txt', 'Początek']);
		});

		it('a Git setting replaces this question', async () => {
			work.repository.git('config', 'pull.rebase', 'true');
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			assert.equal(await work.pull(), 'done');
			assert.deepEqual(work.subjects(), ['n.txt', 'zdalny z.txt', 'Początek']);
		});

		it('warns when the server has the same changes in different commits', async () => {
			work.commit('n.txt', 'n\n');
			work.repository.git('push', '-q');
			work.repository.git('commit', '-q', '--amend', '-m', 'inny opis');
			assert.equal(await work.pull(), 'maybeRebased');
			assert.equal(await work.pull('merge', true), 'done');
		});

		it('does not overwrite uncommitted changes', async () => {
			work.pushFromElsewhere(remote, 'a.txt', 'z serwera\n');
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(work.pull(), /local changes to the following files would be overwritten by merge: a\.txt/);
			assert.equal(work.repository.read('a.txt'), 'moje\n');
		});

		it('a merge conflict can be resolved or the merge aborted', async () => {
			work.pushFromElsewhere(remote, 'a.txt', 'z serwera\n');
			work.commit('a.txt', 'moje\n');
			await work.pull();
			await assert.rejects(work.pull('merge'), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'merge');
			await work.run('abort', {});
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'moje\n']);
			await assert.rejects(work.run('abort', {}), /nothing to abort/);
		});

		it('a rebase held up by a conflict can be finished or aborted', async () => {
			work.pushFromElsewhere(remote, 'a.txt', 'z serwera\n');
			work.commit('a.txt', 'moje\n', 'mój pierwszy');
			work.commit('a.txt', 'moje znowu\n', 'mój drugi');
			await assert.rejects(work.pull('rebase'), /There are merge conflicts/);
			const { operation, branch: name } = await work.head();
			assert.deepEqual([operation, name], ['rebase', undefined]);
			await work.run('abort', {});
			assert.deepEqual([work.current(), work.subjects()[0]], ['main', 'mój drugi']);

			await assert.rejects(work.pull('rebase'), /There are merge conflicts/);
			work.repository.write('a.txt', 'razem\n');
			await work.run('stage', { paths: ['a.txt'] });
			await assert.rejects(work.run('continueOperation', {}), /There are merge conflicts/, 'the second commit conflicts too');
			work.repository.write('a.txt', 'razem znowu\n');
			await work.run('stage', { paths: ['a.txt'] });
			await work.run('continueOperation', {});
			assert.deepEqual(work.subjects(), ['mój drugi', 'mój pierwszy', 'zdalny a.txt', 'Początek']);
			assert.equal((await work.head()).operation, undefined);
		});
	});

	describe('pushing', () => {
		let remote: string;
		beforeEach(() => {
			remote = work.addRemote();
		});

		it('pushes the current branch to where it is pulled from', async () => {
			work.repository.git('branch', '-m', 'inna-nazwa');
			work.repository.git('tag', 'inna-nazwa');
			work.commit('n.txt', 'n\n');
			await work.run('push', {});
			assert.equal((await work.head()).upstream?.ahead, 0);
			assert.equal(work.repository.git('-C', remote, 'log', '-1', '--format=%s', 'main').trim(), 'n.txt');
		});

		it('publishes a new branch and connects it to the server', async () => {
			await work.createBranch('praca');
			await assert.rejects(work.run('push', {}), /The branch "praca" has no remote branch/);
			await assert.rejects(work.pull(), /The branch "praca" has no remote branch/);
			await work.run('publish', { remote: 'origin' });
			assert.deepEqual((await work.head()).upstream, { remote: 'origin', name: 'praca', ahead: 0, behind: 0 });
		});

		it('says that changes must be pulled first, and shows a refusal by the server in its words', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			await assert.rejects(work.run('push', {}), /Try running "Pull" first/);
			await work.pull('rebase');
			fs.writeFileSync(`${remote}/hooks/pre-receive`, '#!/bin/sh\necho "Gałąź main jest chroniona" >&2\nexit 1\n', { mode: 0o755 });
			await assert.rejects(work.run('push', {}), /Git: .*Gałąź main jest chroniona/);
		});

		describe('replacing a branch on the server', () => {
			const onRemote = (): string[] => work.repository.git('-C', remote, 'log', '--format=%s', 'main').trim().split('\n');
			const amend = (): string => work.repository.git('commit', '-q', '--amend', '-m', 'poprawiony');
			beforeEach(() => {
				work.commit('n.txt', 'n\n', 'z błędem');
				work.repository.git('push', '-q');
			});

			it('pushes an amended commit, but only with approval', async () => {
				amend();
				await assert.rejects(work.run('push', {}), /Try running "Pull" first/);
				assert.deepEqual(onRemote(), ['z błędem', 'Początek']);
				await work.run('push', { overwriteBranch: 'main' });
				assert.deepEqual(onRemote(), ['poprawiony', 'Początek']);
			});

			it("does not delete other people's commits, including those already downloaded by `fetch`", async () => {
				work.pushFromElsewhere(remote, 'z.txt', 'z\n');
				amend();
				await assert.rejects(work.run('push', { overwriteBranch: 'main' }), /Try running "Pull" first/);
				await work.run('fetch', { remote: undefined, all: false });
				await assert.rejects(work.run('push', { overwriteBranch: 'main' }), /Can't force push refs to remote/);
				assert.deepEqual(onRemote(), ['zdalny z.txt', 'z błędem', 'Początek']);
			});

			it('deletes commits of others that this branch already contained', async () => {
				work.pushFromElsewhere(remote, 'z.txt', 'z\n');
				await work.pull();
				work.repository.git('reset', '-q', '--hard', 'HEAD~2');
				work.commit('m.txt', 'm\n', 'od nowa');
				await work.run('push', { overwriteBranch: 'main' });
				assert.deepEqual(onRemote(), ['od nowa', 'Początek']);
			});

			it('without a record of what the branch contained, protects the commits on the server', async () => {
				fs.rmSync(path.join(work.folder, '.git/logs'), { recursive: true });
				work.repository.git('config', 'core.logAllRefUpdates', 'false');
				amend();
				await assert.rejects(work.run('push', { overwriteBranch: 'main' }), /Can't force push refs to remote/);
				assert.deepEqual(onRemote(), ['z błędem', 'Początek']);
			});

			it('the approval concerns only the branch that the program asked about', async () => {
				amend();
				await assert.rejects(work.run('push', { overwriteBranch: 'inna' }), /current branch has changed/);
				assert.deepEqual(onRemote(), ['z błędem', 'Początek']);
			});
		});

		it('connects only to a server from the repository settings', async () => {
			for (const name of [remote, '../inne', 'nie-ma']) {
				await assert.rejects(work.run('publish', { remote: name }), /does not exist/);
				await assert.rejects(work.run('fetch', { remote: name, all: false }), /does not exist/);
			}
		});

		it('without a chosen branch says that one must be chosen', async () => {
			work.repository.git('checkout', '-q', '--detach');
			await assert.rejects(work.run('push', {}), /check out a branch/);
			await assert.rejects(work.pull(), /check out a branch/);
		});
	});

	/** Git 2.33 and newer refuses by itself to choose between a merge and a rebase. An older one merges without asking. */
	describe('Git older than 2.33', () => {
		const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim();
		/** The Git of this computer that gives an older version and, like it, does not ask. */
		const oldGit = createScript(
			'git',
			`[ "$1" = --version ] && echo 'git version 2.20.1' && exit\n[ "$1 $2" = 'pull origin' ] && set -- -c pull.rebase=false "$@"\nexec '${realGit}' "$@"`,
		);
		let oldServer: GitServer, remote: string;
		before(async () => {
			const { PATH: previousPath } = process.env;
			process.env['PATH'] = `${oldGit.folder}${path.delimiter}${previousPath}`;
			oldServer = await GitServer.start();
			process.env['PATH'] = previousPath;
		});
		after(async () => {
			await oldServer.stop();
			oldGit.remove();
		});
		beforeEach(async () => {
			work = await oldServer.create();
			remote = work.addRemote();
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
		});

		it('`pull` adds commits from the server', async () => {
			assert.equal(await work.pull(), 'done');
			assert.deepEqual(work.subjects(), ['zdalny z.txt', 'Początek']);
		});

		it('when there are commits on both sides, asks how to join them', async () => {
			work.commit('n.txt', 'n\n');
			assert.equal(await work.pull(), 'diverged');
			assert.deepEqual(work.subjects(), ['n.txt', 'Początek']);
			assert.equal(await work.pull('rebase'), 'done');
			assert.deepEqual(work.subjects(), ['n.txt', 'zdalny z.txt', 'Początek']);
		});

		for (const setting of ['pull.rebase', 'pull.ff', 'branch.main.rebase']) {
			it(`the setting ${setting} replaces this question`, async () => {
				work.repository.git('config', setting, 'false');
				work.commit('n.txt', 'n\n');
				assert.equal(await work.pull(), 'done');
				assert.equal(work.repository.git('log', '-1', '--format=%P').trim().split(' ').length, 2);
			});
		}
	});

	it('does not touch an untrusted repository', async () => {
		fs.rmSync(`${server.root}/data/trusted-folders.json`);
		assert.deepEqual(await work.run('head', {}), { kind: 'untrusted', root: work.folder });
		const refused = [
			work.run('refs', {}),
			work.checkout(branch('main')),
			work.createBranch('nowa'),
			work.run('deleteBranch', { name: 'main', force: true }),
			work.run('popStash', {}),
			work.run('fetch', { remote: undefined, all: true }),
			work.pull(),
			work.run('push', {}),
			work.run('publish', { remote: 'origin' }),
			work.run('continueOperation', {}),
			work.run('abort', {}),
		];
		for (const result of await Promise.allSettled(refused)) {
			assert.match(String(result.status === 'rejected' && result.reason), /not trusted/);
		}
	});

	describe('rejects invalid commands', () => {
		const ref = (type: unknown, name: unknown): object => ({ ref: { type, name }, localChanges: 'keep' });
		const cases: [string, keyof GitChannelCommands, object][] = [
			['option in place of a branch', 'checkout', ref('branch', '--detach')],
			['option in place of a remote branch', 'checkout', ref('remoteBranch', '-f')],
			['option in place of a new branch', 'checkout', { newBranch: '-D', localChanges: 'keep' }],
			['empty name', 'checkout', ref('branch', '')],
			['name too long', 'checkout', ref('branch', 'x'.repeat(1_001))],
			['null character', 'checkout', ref('branch', 'a\0b')],
			['unknown kind', 'checkout', ref('commit', 'main')],
			['`null` instead of a branch', 'checkout', { ref: null, localChanges: 'keep' }],
			['no branch', 'checkout', { localChanges: 'keep' }],
			['unknown decision about changes', 'checkout', { ref: branch('main'), localChanges: 'drop' }],
			['option in place of the branch to delete', 'deleteBranch', { name: '-r' }],
			['option in place of a server', 'fetch', { remote: '--upload-pack=touch x' }],
			['option in place of a server when publishing', 'publish', { remote: '--force' }],
			['option in place of the branch to replace', 'push', { overwriteBranch: '--force' }],
			['`null` in place of the branch to replace', 'push', { overwriteBranch: null }],
			['unknown way of joining', 'pull', { mode: '--force' }],
			['answer with a line ending', 'answer', { id: 1, answer: 'a\nb' }],
			['answer too long', 'answer', { id: 1, answer: 'x'.repeat(10_001) }],
			['answer without a number', 'answer', { answer: 'x' }],
		];
		for (const [name, command, args] of cases) {
			it(name, () => assert.rejects(work.run(command, args as never)));
		}
	});
});
