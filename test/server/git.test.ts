import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, type ServerConnection } from '../../src/client/connection.js';
import { toChanges } from '../../src/server/git.js';
import type { GitChange, GitChannelCommands, GitRepositoryStatus, GitState } from '../../src/shared/protocol.js';
import { createRepository, createScript, type TestRepository } from '../gitRepository.js';

const summary = ({ group, type, path: file, originalPath }: GitChange): string =>
	`${group} ${type} ${originalPath ? `${originalPath} -> ` : ''}${file}`;

describe('groups of Git changes', () => {
	const cases: [string, string[]][] = [
		['M ', ['index modified a']],
		[' M', ['workingTree modified a']],
		['MM', ['index modified a', 'workingTree modified a']],
		['AM', ['index added a', 'workingTree modified a']],
		['??', ['workingTree untracked a']],
		['D ', ['index deleted a']],
		[' D', ['workingTree deleted a']],
		[' T', ['workingTree typeChanged a']],
		[' A', ['workingTree intentToAdd a']],
		['UU', ['merge bothModified a']],
		['AA', ['merge bothAdded a']],
		['DU', ['merge deletedByUs a']],
		['UD', ['merge deletedByThem a']],
	];
	for (const [code, expected] of cases) {
		it(`"${code}"`, () => assert.deepEqual(toChanges({ x: code[0]!, y: code[1]!, path: 'a' }).map(summary), expected));
	}
	it('a rename belongs only to the staged changes', () => {
		assert.deepEqual(toChanges({ x: 'R', y: 'M', path: 'stary', rename: 'nowy' }).map(summary), [
			'index renamed stary -> nowy',
			'workingTree modified nowy',
		]);
	});
});

describe('Git on the server', () => {
	let root: string, data: string, work: string, server: LocalServer, connection: ServerConnection, repository: TestRepository;
	const file = (name: string): string => path.join(work, name);
	const git = <K extends keyof GitChannelCommands>(command: K, args: Omit<GitChannelCommands[K]['args'], 'folder'>, folder = work) =>
		connection.git(command, { folder, ...args });
	const state = (folder = work): Promise<GitState> => connection.git('status', { folder });
	const status = async (folder = work): Promise<GitRepositoryStatus> => {
		const result = await state(folder);
		assert.ok(result.kind === 'ready', result.kind);
		return result;
	};
	const changes = async (): Promise<string[]> => (await status()).changes.map(summary);
	const content = async (name: string, version: 'head' | 'index'): Promise<string | undefined> => {
		const result = await git('content', { path: name, version });
		return result && Buffer.from(result.buffer).toString();
	};

	before(async () => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-git-')));
		data = path.join(root, 'data');
		// The server inherits the environment, and the settings of the person running the tests must not change their result.
		process.env['GIT_CONFIG_GLOBAL'] = process.env['GIT_CONFIG_SYSTEM'] = '/dev/null';
		// This is what the environment looks like when the program runs as an editor started by Git.
		process.env['GIT_DIR'] = '/nie/ma';
		server = await startLocalServer(path.resolve('out/server.mjs'), data);
		delete process.env['GIT_DIR'];
		connection = await connect({ ...server, pathCaseSensitive: true });
	});
	after(async () => {
		connection.dispose();
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
	});
	beforeEach(async () => {
		work = fs.mkdtempSync(path.join(root, 'repo-'));
		fs.writeFileSync(file('a.txt'), 'jeden\n');
		fs.writeFileSync(file('ab.txt'), 'dwa\n');
		repository = createRepository(work);
		await git('trust', { root: work });
	});

	it('shows the branch, commit and changes', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('nowy ą.txt', 'x');
		repository.git('mv', 'ab.txt', 'b.txt');
		const { branch, commit, root: found, operation, isIncomplete } = await status();
		assert.deepEqual(
			{ branch, commit, found, operation, isIncomplete },
			{ branch: 'main', commit: repository.git('rev-parse', 'HEAD').trim(), found: work, operation: undefined, isIncomplete: false },
		);
		assert.deepEqual(await changes(), ['workingTree modified a.txt', 'index renamed ab.txt -> b.txt', 'workingTree untracked nowy ą.txt']);
	});

	it('finds the repository from a subfolder, and outside a repository says that there is none', async () => {
		fs.mkdirSync(file('src/ui'), { recursive: true });
		assert.equal((await status(file('src/ui'))).root, work);
		assert.deepEqual(await state(root), { kind: 'none' });
	});

	it('the version changes after staging and after a commit, not after just saving a file', async () => {
		const first = await status();
		repository.write('a.txt', 'zmiana\n');
		assert.equal((await status()).version, first.version);
		await git('stage', { paths: ['a.txt'] });
		const staged = await status();
		assert.notEqual(staged.version, first.version);
		repository.git('commit', '-q', '-m', 'x');
		assert.notEqual((await status()).version, staged.version);
	});

	it('stages changes for a commit and unstages them', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('katalog/nowy.txt', 'x');
		fs.rmSync(file('ab.txt'));
		await git('stage', { paths: ['a.txt', 'katalog/nowy.txt', 'ab.txt'] });
		assert.deepEqual(repository.status(), ['M  a.txt', 'D  ab.txt', 'A  katalog/nowy.txt']);
		await git('unstage', { paths: ['a.txt', 'katalog/nowy.txt'] });
		assert.deepEqual(repository.status(), [' M a.txt', 'D  ab.txt', '?? katalog/nowy.txt']);
	});

	it('a file name is not a pattern: the other files stay unchanged', async () => {
		repository.write('a*.txt', 'wzorzec\n');
		repository.git('add', '-A');
		repository.git('commit', '-q', '-m', 'x');
		for (const name of ['a*.txt', 'a.txt', 'ab.txt']) {
			repository.write(name, 'zmiana\n');
		}
		await git('stage', { paths: ['a*.txt'] });
		assert.deepEqual(repository.status(), ['M  a*.txt', ' M a.txt', ' M ab.txt']);
		await git('unstage', { paths: ['a*.txt'] });
		await git('restore', { paths: ['a*.txt'] });
		assert.deepEqual(repository.status(), [' M a.txt', ' M ab.txt']);
		repository.write('n*', 'x');
		repository.write('nowy', 'x');
		await git('clean', { paths: ['n*'] });
		assert.deepEqual(repository.status(), [' M a.txt', ' M ab.txt', '?? nowy']);
	});

	it('restores a file to the staged version, not to the last commit', async () => {
		repository.write('a.txt', 'wybrana\n');
		await git('stage', { paths: ['a.txt'] });
		repository.write('a.txt', 'późniejsza\n');
		await git('restore', { paths: ['a.txt'] });
		assert.equal(repository.read('a.txt'), 'wybrana\n');
	});

	it('gives the content from the commit and the staged one', async () => {
		repository.write('a.txt', 'wybrana ą\n');
		repository.write('nowy.txt', 'nowy\n');
		await git('stage', { paths: ['a.txt', 'nowy.txt'] });
		repository.write('a.txt', 'późniejsza\n');
		assert.equal(await content('a.txt', 'head'), 'jeden\n');
		assert.equal(await content('a.txt', 'index'), 'wybrana ą\n');
		assert.equal(await content('nowy.txt', 'head'), undefined);
		assert.equal(await content('nowy.txt', 'index'), 'nowy\n');
		assert.equal(await content('nie-ma.txt', 'index'), undefined);
	});

	it('commits the staged changes or all of them, with a message of several lines', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('nowy.txt', 'x');
		await git('stage', { paths: ['a.txt'] });
		await git('commit', { message: 'Tytuł\n\n# to nie komentarz\n--amend', all: false });
		assert.equal(repository.git('log', '-1', '--format=%B').trim(), 'Tytuł\n\n# to nie komentarz\n--amend');
		assert.deepEqual(repository.status(), ['?? nowy.txt']);
		await git('commit', { message: 'Reszta', all: true });
		assert.deepEqual(repository.status(), []);
	});

	it('amends the last commit, and without a message keeps its existing one', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('nowy.txt', 'x');
		await git('stage', { paths: ['a.txt'] });
		await git('commit', { message: undefined, all: false, amend: true });
		assert.equal(repository.git('log', '--format=%s').trim(), 'Początek');
		assert.equal(repository.git('show', 'HEAD:a.txt'), 'zmiana\n');
		await git('commit', { message: 'Inny opis', all: false, amend: true });
		assert.equal(repository.git('log', '--format=%s').trim(), 'Inny opis');
		assert.deepEqual(repository.status(), ['?? nowy.txt'], 'the unstaged changes stayed');
		await git('commit', { message: undefined, all: true, amend: true });
		assert.deepEqual(repository.status(), []);
		assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
	});

	it('works in a repository without commits', async () => {
		work = fs.mkdtempSync(path.join(root, 'puste-'));
		repository = createRepository(work);
		await git('trust', { root: work });
		repository.write('a.txt', 'x\n');
		await git('stage', { paths: ['a.txt'] });
		assert.equal((await status()).commit, undefined);
		assert.equal(await content('a.txt', 'head'), undefined);
		await git('unstage', { paths: ['a.txt'] });
		assert.deepEqual(repository.status(), ['?? a.txt']);
		await assert.rejects(git('commit', { message: 'x', all: false, amend: true }), /nothing to amend/);
		await git('commit', { message: 'Pierwszy', all: true });
		assert.equal(repository.git('log', '--format=%s').trim(), 'Pierwszy');
	});

	it('runs changes requested at once one after another', async () => {
		const names = Array.from({ length: 8 }, (_, i) => `plik-${i}.txt`);
		names.forEach(name => repository.write(name, name));
		await Promise.all(names.map(name => git('stage', { paths: [name] })));
		assert.deepEqual(
			repository.status(),
			names.map(name => `A  ${name}`),
		);
	});

	it('waits until another process releases the repository', async () => {
		repository.write('a.txt', 'zmiana\n');
		fs.writeFileSync(file('.git/index.lock'), '');
		setTimeout(() => fs.rmSync(file('.git/index.lock')), 200);
		await git('stage', { paths: ['a.txt'] });
		assert.deepEqual(repository.status(), ['M  a.txt']);
	});

	describe('errors', () => {
		it('says why a repository hook rejected the commit', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\necho "Testy nie przeszły" >&2\nexit 1\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await assert.rejects(git('commit', { message: 'x', all: true }), /Git: Testy nie przeszły/);
			assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
		});

		it('says how to set the author', async () => {
			repository.git('config', '--unset', 'user.email');
			repository.write('a.txt', 'zmiana\n');
			await assert.rejects(git('commit', { message: 'x', all: true }), /Make sure you configure your "user.name" and "user.email" in git/);
		});

		it('says what to do when GPG has nowhere to ask for a passphrase', async () => {
			const gpg = createScript(
				'gpg',
				'cat > /dev/null\necho "[GNUPG:] PINENTRY_LAUNCHED 1 curses" >&2\necho "gpg: signing failed: Inappropriate ioctl for device" >&2\nexit 2',
			);
			try {
				repository.git('config', 'gpg.program', gpg.file);
				repository.git('config', 'commit.gpgSign', 'true');
				repository.write('a.txt', 'zmiana\n');
				await assert.rejects(git('commit', { message: 'x', all: true }), /sign anything in a terminal first/);
				assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
			} finally {
				gpg.remove();
			}
		});

		it('a commit stopped from outside does not pass for a successful one', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\nkill -KILL $PPID\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await assert.rejects(git('commit', { message: 'x', all: true }), /was stopped by SIGKILL/);
		});

		it('a repository hook can use file name patterns', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\ntest "$(git ls-files "*.txt" | wc -l)" -eq 2\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await git('commit', { message: 'x', all: true });
		});

		it('a repository hook has no access to the terminal', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\nif (: </dev/tty) 2>/dev/null; then echo "jest terminal" >&2; exit 1; fi\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await git('commit', { message: 'x', all: true });
		});
	});

	describe('trust', () => {
		/** Git runs this program on every `git status`. */
		const createTrap = (): string => {
			const trap = file('pulapka.sh'),
				mark = path.join(root, `uruchomiono-${path.basename(work)}`);
			fs.writeFileSync(trap, `#!/bin/sh\ntouch '${mark}'\n`, { mode: 0o755 });
			repository.git('config', 'core.fsmonitor', trap);
			return mark;
		};
		const untrusted = (): void => {
			work = fs.mkdtempSync(path.join(root, 'obce-'));
			fs.writeFileSync(file('a.txt'), 'jeden\n');
			repository = createRepository(work);
			repository.write('a.txt', 'zmiana\n');
		};

		it('without approval does not run Git, so the repository configuration executes nothing', async () => {
			untrusted();
			const mark = createTrap();
			assert.deepEqual(await state(), { kind: 'untrusted', root: work });
			const refused = [
				git('stage', { paths: ['a.txt'] }),
				git('unstage', { paths: ['a.txt'] }),
				git('restore', { paths: ['a.txt'] }),
				git('clean', { paths: ['a.txt'] }),
				git('remove', { paths: ['a.txt'] }),
				git('commit', { message: 'x', all: true }),
				git('content', { path: 'a.txt', version: 'head' }),
			];
			for (const result of await Promise.allSettled(refused)) {
				assert.match(String(result.status === 'rejected' && result.reason), /not trusted/);
			}
			assert.equal(fs.existsSync(mark), false);
			assert.equal(repository.read('a.txt'), 'zmiana\n');
			// Checks the trap itself: after the approval Git runs it.
			await git('trust', { root: work });
			await status();
			assert.equal(fs.existsSync(mark), true);
		});

		it('the approval concerns the repository that the user saw', async () => {
			untrusted();
			await assert.rejects(git('trust', { root }), /has changed/);
			assert.equal((await state()).kind, 'untrusted');
		});

		it('swapping the folder for a link to another repository requires a new approval', async () => {
			const trusted = work;
			untrusted();
			fs.rmSync(trusted, { recursive: true });
			fs.symlinkSync(work, trusted);
			assert.equal((await state(trusted)).kind, 'untrusted');
		});

		it('a damaged repository does not lead to a parent one that nobody asked about', async () => {
			untrusted();
			const mark = createTrap(),
				inner = file('w srodku');
			fs.mkdirSync(path.join(inner, '.git'), { recursive: true });
			await connection.git('trust', { folder: inner, root: inner });
			assert.deepEqual(await state(inner), { kind: 'none' });
			assert.equal(fs.existsSync(mark), false);
		});

		it('remembers the approval in a file that only the user can read, and does not believe a damaged file', async () => {
			const list = path.join(data, 'trusted-folders.json');
			assert.equal(fs.statSync(list).mode & 0o777, 0o600);
			assert.ok((JSON.parse(fs.readFileSync(list, 'utf8')) as { folders: string[] }).folders.includes(work));
			for (const broken of [
				'{',
				'null',
				'{"version":2,"folders":["/"]}',
				'{"version":1,"folders":"/"}',
				'{"version":1,"folders":[".",3]}',
			]) {
				fs.writeFileSync(list, broken);
				assert.equal((await state()).kind, 'untrusted', broken);
			}
		});
	});

	describe('rejects invalid commands', () => {
		const cases: [string, string, unknown][] = [
			['unknown command', 'gc', {}],
			['name from the object prototype', 'toString', {}],
			['missing argument', 'status', undefined],
			['relative folder', 'status', { folder: 'repo' }],
			['empty list of files', 'stage', { paths: [] }],
			['path outside the repository', 'stage', { paths: ['../x'] }],
			['path with `..` inside', 'clean', { paths: ['a/../../x'] }],
			['absolute path', 'restore', { paths: ['/etc/passwd'] }],
			['empty path', 'clean', { paths: [''] }],
			['whole folder', 'clean', { paths: ['.'] }],
			['subfolder', 'clean', { paths: ['src/'] }],
			['null character', 'stage', { paths: ['a\0b'] }],
			['backslash', 'clean', { paths: ['a\\b'] }],
			['path too long', 'stage', { paths: ['x'.repeat(5000)] }],
			['too many paths', 'stage', { paths: Array.from({ length: 20_001 }, () => 'a') }],
			['empty message', 'commit', { message: ' \n', all: true }],
			['no message for a new commit', 'commit', { all: true }],
			['empty message for an amended commit', 'commit', { message: '', all: true, amend: true }],
			['message too long', 'commit', { message: 'x'.repeat(100_001), all: true }],
			['unknown version', 'content', { path: 'a.txt', version: 'HEAD~1' }],
		];
		for (const [name, command, args] of cases) {
			it(name, async () => {
				const argument = args && { folder: work, ...args };
				await assert.rejects(connection.git(command as 'status', argument as { folder: string }));
			});
		}
	});
});
