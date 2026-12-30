import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import { after, before, beforeEach, describe, it } from 'node:test';
import type { GitChannelCommands } from '../../src/shared/protocol.js';
import { branch, GitServer, remoteBranch, tag, type Workspace } from './gitHarness.js';

describe('gałęzie i inne serwery', () => {
	let server: GitServer, work: Workspace;
	before(async () => {
		server = await GitServer.start();
	});
	after(() => server.stop());
	beforeEach(async () => {
		work = await server.create();
	});

	describe('miejsce w historii', () => {
		it('podaje gałąź, połączoną z nią gałąź zdalną i różnicę między nimi', async () => {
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

		it('bez gałęzi podaje commit i tag', async () => {
			work.repository.git('tag', 'v1');
			work.repository.git('checkout', '-q', '--detach');
			const { branch: name, tag: tagName, commit } = await work.head();
			assert.deepEqual([name, tagName, commit], [undefined, 'v1', work.repository.git('rev-parse', 'HEAD').trim()]);
			work.commit('n.txt', 'n\n');
			assert.equal((await work.head()).tag, undefined);
		});

		it('nie pokazuje hasła zapisanego w adresie', async () => {
			work.repository.git('remote', 'add', 'origin', 'https://ja:tajne@serwer.example/x.git');
			work.repository.git('remote', 'add', 'ssh', 'ssh://git@serwer.example:2222/x.git');
			assert.deepEqual(
				(await work.head()).remotes.map(({ url }) => url),
				['https://ja@serwer.example/x.git', 'ssh://git@serwer.example:2222/x.git'],
			);
		});

		it('w repozytorium bez commitów zna nazwę gałęzi', async () => {
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			const { branch: name, commit, upstream } = await work.head();
			assert.deepEqual([name, commit, upstream], ['pusta', undefined, undefined]);
		});
	});

	it('podaje gałęzie i tagi od ostatnio zmienionych, z ostatnim commitem', async () => {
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

	describe('przełączanie', () => {
		it('na gałąź, także o nazwie takiej jak katalog albo tag', async () => {
			work.commit('docs/x.txt', 'x\n');
			work.repository.git('branch', 'docs');
			work.repository.git('tag', 'docs', 'HEAD~1');
			assert.equal(await work.checkout(branch('docs')), 'done');
			assert.equal((await work.head()).branch, 'docs');
			assert.equal(await work.checkout(tag('docs')), 'done');
			assert.deepEqual([(await work.head()).branch, (await work.head()).tag], [undefined, 'docs']);
		});

		it('z gałęzi zdalnej tworzy połączoną z nią lokalną, a istniejącej używa', async () => {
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

		it('tworzy gałąź tutaj, w innym miejscu i w repozytorium bez commitów', async () => {
			work.commit('n.txt', 'n\n');
			await work.createBranch('stad');
			assert.deepEqual([work.current(), work.subjects()[0]], ['stad', 'n.txt']);
			work.repository.git('tag', 'v1', 'main~1');
			await work.createBranch('z-taga', tag('v1'));
			assert.deepEqual([work.current(), work.subjects()], ['z-taga', ['Początek']]);
			work.addRemote();
			await work.createBranch('ze-zdalnej', remoteBranch('origin/z-taga'));
			assert.equal((await work.head()).upstream, undefined, 'nowa gałąź nie jest połączona, więc `push` nie zmieni cudzej');
			await assert.rejects(work.createBranch('main'), /a branch named 'main' already exists/i);
			await assert.rejects(work.createBranch('zła nazwa'), /not a valid branch name/);
			work.repository.git('checkout', '-q', '--orphan', 'pusta');
			await work.createBranch('inna-pusta');
			assert.equal((await work.head()).branch, 'inna-pusta');
		});
	});

	describe('przełączanie, które nadpisałoby zmiany', () => {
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

		it('bez decyzji użytkownika niczego nie zmienia', async () => {
			assert.equal(await work.checkout(branch('inna')), 'blocked');
			assert.equal(await work.createBranch('jeszcze', branch('inna')), 'blocked');
			assert.equal(work.current(), 'main');
			assert.deepEqual(work.repository.status(), DIRTY);
		});

		it('chowa zmiany, a potem je przywraca', async () => {
			assert.equal(await work.checkout(branch('inna'), 'stash'), 'done');
			assert.deepEqual([work.current(), work.repository.status()], ['inna', []]);
			await work.checkout(branch('main'));
			await work.run('popStash', {});
			assert.deepEqual(work.repository.status().sort(), [' M a.txt', ' M b.txt', '?? obok.txt']);
			await assert.rejects(work.run('popStash', {}), /There are no stashes in the repository/);
		});

		it('przenosi zmiany na drugą gałąź', async () => {
			assert.equal(await work.checkout(branch('inna'), 'migrate'), 'done');
			assert.equal(work.current(), 'inna');
			assert.equal(work.repository.read('a.txt'), 'JEDEN\ndwa\nTRZY\n');
			assert.equal(work.repository.git('stash', 'list'), '');
		});

		it('przeniesione zmiany mogą być w konflikcie, a schowana kopia wtedy zostaje', async () => {
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(work.checkout(branch('inna'), 'migrate'), /merge conflicts while applying the stash/);
			assert.match(work.repository.read('a.txt'), /<<<<<<</);
			assert.notEqual(work.repository.git('stash', 'list'), '');
		});

		it('odrzuca zmiany, ale nie rusza plików, które nie przeszkadzają', async () => {
			assert.equal(await work.checkout(branch('inna'), 'discard'), 'done');
			assert.deepEqual([work.current(), work.repository.status()], ['inna', ['?? obok.txt']]);
		});

		it('przeszkadzać może też plik, którego Git nie śledzi', async () => {
			work.repository.git('checkout', '-q', '-f', 'main');
			work.repository.write('nowy.txt', 'mój\n');
			assert.equal(await work.checkout(branch('inna')), 'blocked');
			assert.equal(await work.checkout(branch('inna'), 'stash'), 'done');
			assert.equal(work.repository.read('nowy.txt'), 'z gałęzi\n');
		});

		it('gdy przełączyć się nie da, schowane zmiany wracają na miejsce', async () => {
			await assert.rejects(work.checkout(branch('nie-ma'), 'stash'));
			assert.deepEqual(work.repository.status(), DIRTY);
			assert.equal(work.repository.git('stash', 'list'), '');
		});

		it('gdy nie ma czego schować, nie sięga po zmiany schowane wcześniej', async () => {
			work.repository.git('stash', 'push', '-q', '-u');
			await assert.rejects(work.checkout(branch('inna'), 'migrate'), /no changes to stash/);
			assert.deepEqual([work.current(), work.repository.status()], ['main', []]);
			assert.notEqual(work.repository.git('stash', 'list'), '');
		});
	});

	it('usuwa gałąź, a gdy zniknęłyby jej commity, wymaga potwierdzenia', async () => {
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

	describe('pobieranie', () => {
		let remote: string;
		beforeEach(() => {
			remote = work.addRemote();
		});

		it('`fetch` niczego nie zmienia w plikach', async () => {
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

		it('`pull` dodaje commity z serwera', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			assert.equal(await work.pull(), 'done');
			assert.equal(work.repository.read('z.txt'), 'z\n');
			assert.equal(await work.pull(), 'done', 'nic nowego to nie błąd');
		});

		it('gdy commity są po obu stronach, pyta, jak je połączyć', async () => {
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

		it('ustawienie Gita zastępuje to pytanie', async () => {
			work.repository.git('config', 'pull.rebase', 'true');
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			assert.equal(await work.pull(), 'done');
			assert.deepEqual(work.subjects(), ['n.txt', 'zdalny z.txt', 'Początek']);
		});

		it('ostrzega, gdy na serwerze są te same zmiany w innych commitach', async () => {
			work.commit('n.txt', 'n\n');
			work.repository.git('push', '-q');
			work.repository.git('commit', '-q', '--amend', '-m', 'inny opis');
			assert.equal(await work.pull(), 'maybeRebased');
			assert.equal(await work.pull('merge', true), 'done');
		});

		it('nie nadpisuje niezatwierdzonych zmian', async () => {
			work.pushFromElsewhere(remote, 'a.txt', 'z serwera\n');
			work.repository.write('a.txt', 'moje\n');
			await assert.rejects(work.pull(), /local changes to the following files would be overwritten by merge: a\.txt/);
			assert.equal(work.repository.read('a.txt'), 'moje\n');
		});

		it('konflikt przy scalaniu można rozwiązać albo z niego zrezygnować', async () => {
			work.pushFromElsewhere(remote, 'a.txt', 'z serwera\n');
			work.commit('a.txt', 'moje\n');
			await work.pull();
			await assert.rejects(work.pull('merge'), /There are merge conflicts/);
			assert.equal((await work.head()).operation, 'merge');
			await work.run('abort', {});
			assert.deepEqual([(await work.head()).operation, work.repository.read('a.txt')], [undefined, 'moje\n']);
			await assert.rejects(work.run('abort', {}), /nothing to abort/);
		});

		it('rebase wstrzymany przez konflikt można dokończyć albo przerwać', async () => {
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
			await assert.rejects(work.run('continueOperation', {}), /There are merge conflicts/, 'drugi commit też jest w konflikcie');
			work.repository.write('a.txt', 'razem znowu\n');
			await work.run('stage', { paths: ['a.txt'] });
			await work.run('continueOperation', {});
			assert.deepEqual(work.subjects(), ['mój drugi', 'mój pierwszy', 'zdalny a.txt', 'Początek']);
			assert.equal((await work.head()).operation, undefined);
		});
	});

	describe('wysyłanie', () => {
		let remote: string;
		beforeEach(() => {
			remote = work.addRemote();
		});

		it('wysyła bieżącą gałąź tam, skąd się ją pobiera', async () => {
			work.repository.git('branch', '-m', 'inna-nazwa');
			work.repository.git('tag', 'inna-nazwa');
			work.commit('n.txt', 'n\n');
			await work.run('push', {});
			assert.equal((await work.head()).upstream?.ahead, 0);
			assert.equal(work.repository.git('-C', remote, 'log', '-1', '--format=%s', 'main').trim(), 'n.txt');
		});

		it('publikuje nową gałąź i łączy ją z serwerem', async () => {
			await work.createBranch('praca');
			await assert.rejects(work.run('push', {}), /The branch "praca" has no remote branch/);
			await assert.rejects(work.pull(), /The branch "praca" has no remote branch/);
			await work.run('publish', { remote: 'origin' });
			assert.deepEqual((await work.head()).upstream, { remote: 'origin', name: 'praca', ahead: 0, behind: 0 });
		});

		it('mówi, że najpierw trzeba pobrać zmiany, a odmowę serwera pokazuje jego słowami', async () => {
			work.pushFromElsewhere(remote, 'z.txt', 'z\n');
			work.commit('n.txt', 'n\n');
			await assert.rejects(work.run('push', {}), /Try running "Pull" first/);
			await work.pull('rebase');
			fs.writeFileSync(`${remote}/hooks/pre-receive`, '#!/bin/sh\necho "Gałąź main jest chroniona" >&2\nexit 1\n', { mode: 0o755 });
			await assert.rejects(work.run('push', {}), /Git: .*Gałąź main jest chroniona/);
		});

		describe('zastępowanie gałęzi na serwerze', () => {
			const onRemote = (): string[] => work.repository.git('-C', remote, 'log', '--format=%s', 'main').trim().split('\n');
			const amend = (): string => work.repository.git('commit', '-q', '--amend', '-m', 'poprawiony');
			beforeEach(() => {
				work.commit('n.txt', 'n\n', 'z błędem');
				work.repository.git('push', '-q');
			});

			it('wysyła poprawiony commit, ale tylko za zgodą', async () => {
				amend();
				await assert.rejects(work.run('push', {}), /Try running "Pull" first/);
				assert.deepEqual(onRemote(), ['z błędem', 'Początek']);
				await work.run('push', { overwriteBranch: 'main' });
				assert.deepEqual(onRemote(), ['poprawiony', 'Początek']);
			});

			it('nie kasuje cudzych commitów, także tych, które pobrał już `fetch`', async () => {
				work.pushFromElsewhere(remote, 'z.txt', 'z\n');
				amend();
				await assert.rejects(work.run('push', { overwriteBranch: 'main' }), /Try running "Pull" first/);
				await work.run('fetch', { remote: undefined, all: false });
				await assert.rejects(work.run('push', { overwriteBranch: 'main' }), /Can't force push refs to remote/);
				assert.deepEqual(onRemote(), ['zdalny z.txt', 'z błędem', 'Początek']);
			});

			it('zgoda dotyczy tylko gałęzi, o którą program pytał', async () => {
				amend();
				await assert.rejects(work.run('push', { overwriteBranch: 'inna' }), /current branch has changed/);
				assert.deepEqual(onRemote(), ['z błędem', 'Początek']);
			});
		});

		it('łączy się tylko z serwerem z ustawień repozytorium', async () => {
			for (const name of [remote, '../inne', 'nie-ma']) {
				await assert.rejects(work.run('publish', { remote: name }), /does not exist/);
				await assert.rejects(work.run('fetch', { remote: name, all: false }), /does not exist/);
			}
		});

		it('bez wybranej gałęzi mówi, że trzeba ją wybrać', async () => {
			work.repository.git('checkout', '-q', '--detach');
			await assert.rejects(work.run('push', {}), /check out a branch/);
			await assert.rejects(work.pull(), /check out a branch/);
		});
	});

	it('niezaufanego repozytorium nie dotyka', async () => {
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

	describe('odrzuca niepoprawne polecenia', () => {
		const ref = (type: unknown, name: unknown): object => ({ ref: { type, name }, localChanges: 'keep' });
		const cases: [string, keyof GitChannelCommands, object][] = [
			['opcja w miejscu gałęzi', 'checkout', ref('branch', '--detach')],
			['opcja w miejscu gałęzi zdalnej', 'checkout', ref('remoteBranch', '-f')],
			['opcja w miejscu nowej gałęzi', 'checkout', { newBranch: '-D', localChanges: 'keep' }],
			['pusta nazwa', 'checkout', ref('branch', '')],
			['za długa nazwa', 'checkout', ref('branch', 'x'.repeat(1_001))],
			['znak zerowy', 'checkout', ref('branch', 'a\0b')],
			['nieznany rodzaj', 'checkout', ref('commit', 'main')],
			['`null` zamiast gałęzi', 'checkout', { ref: null, localChanges: 'keep' }],
			['brak gałęzi', 'checkout', { localChanges: 'keep' }],
			['nieznana decyzja o zmianach', 'checkout', { ref: branch('main'), localChanges: 'drop' }],
			['opcja w miejscu usuwanej gałęzi', 'deleteBranch', { name: '-r' }],
			['opcja w miejscu serwera', 'fetch', { remote: '--upload-pack=touch x' }],
			['opcja w miejscu serwera przy publikowaniu', 'publish', { remote: '--force' }],
			['opcja w miejscu zastępowanej gałęzi', 'push', { overwriteBranch: '--force' }],
			['`null` w miejscu zastępowanej gałęzi', 'push', { overwriteBranch: null }],
			['nieznany sposób łączenia', 'pull', { mode: '--force' }],
			['odpowiedź z końcem wiersza', 'answer', { id: 1, answer: 'a\nb' }],
			['za długa odpowiedź', 'answer', { id: 1, answer: 'x'.repeat(10_001) }],
			['odpowiedź bez numeru', 'answer', { answer: 'x' }],
		];
		for (const [name, command, args] of cases) {
			it(name, () => assert.rejects(work.run(command, args as never)));
		}
	});
});
