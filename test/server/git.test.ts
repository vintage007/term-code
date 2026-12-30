import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, type ServerConnection } from '../../src/client/connection.js';
import { toChanges } from '../../src/server/git.js';
import type { GitChange, GitChannelCommands, GitRepositoryStatus, GitState } from '../../src/shared/protocol.js';
import { createRepository, type TestRepository } from '../gitRepository.js';

const summary = ({ group, type, path: file, originalPath }: GitChange): string =>
	`${group} ${type} ${originalPath ? `${originalPath} -> ` : ''}${file}`;

describe('grupy zmian Gita', () => {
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
		it(`„${code}”`, () => assert.deepEqual(toChanges({ x: code[0]!, y: code[1]!, path: 'a' }).map(summary), expected));
	}
	it('zmiana nazwy należy tylko do wybranych zmian', () => {
		assert.deepEqual(toChanges({ x: 'R', y: 'M', path: 'stary', rename: 'nowy' }).map(summary), [
			'index renamed stary -> nowy',
			'workingTree modified nowy',
		]);
	});
});

describe('Git na serwerze', () => {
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
		// Serwer dziedziczy środowisko, a ustawienia osoby uruchamiającej testy nie mogą zmienić ich wyniku.
		process.env['GIT_CONFIG_GLOBAL'] = process.env['GIT_CONFIG_SYSTEM'] = '/dev/null';
		// Tak wygląda środowisko, gdy program działa jako edytor uruchomiony przez Gita.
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

	it('pokazuje gałąź, commit i zmiany', async () => {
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

	it('znajduje repozytorium z podkatalogu, a poza repozytorium mówi, że go nie ma', async () => {
		fs.mkdirSync(file('src/ui'), { recursive: true });
		assert.equal((await status(file('src/ui'))).root, work);
		assert.deepEqual(await state(root), { kind: 'none' });
	});

	it('wersja zmienia się po wybraniu zmian i po commicie, a nie po samym zapisie pliku', async () => {
		const first = await status();
		repository.write('a.txt', 'zmiana\n');
		assert.equal((await status()).version, first.version);
		await git('stage', { paths: ['a.txt'] });
		const staged = await status();
		assert.notEqual(staged.version, first.version);
		repository.git('commit', '-q', '-m', 'x');
		assert.notEqual((await status()).version, staged.version);
	});

	it('wybiera zmiany do commita i z niego wycofuje', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('katalog/nowy.txt', 'x');
		fs.rmSync(file('ab.txt'));
		await git('stage', { paths: ['a.txt', 'katalog/nowy.txt', 'ab.txt'] });
		assert.deepEqual(repository.status(), ['M  a.txt', 'D  ab.txt', 'A  katalog/nowy.txt']);
		await git('unstage', { paths: ['a.txt', 'katalog/nowy.txt'] });
		assert.deepEqual(repository.status(), [' M a.txt', 'D  ab.txt', '?? katalog/nowy.txt']);
	});

	it('nazwa pliku nie jest wzorcem: pozostałe pliki zostają bez zmian', async () => {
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

	it('przywraca plik do wersji wybranej do commita, a nie do ostatniego commita', async () => {
		repository.write('a.txt', 'wybrana\n');
		await git('stage', { paths: ['a.txt'] });
		repository.write('a.txt', 'późniejsza\n');
		await git('restore', { paths: ['a.txt'] });
		assert.equal(repository.read('a.txt'), 'wybrana\n');
	});

	it('podaje treść z commita i wybraną do niego', async () => {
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

	it('zatwierdza wybrane zmiany albo wszystkie, z opisem w kilku wierszach', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('nowy.txt', 'x');
		await git('stage', { paths: ['a.txt'] });
		await git('commit', { message: 'Tytuł\n\n# to nie komentarz\n--amend', all: false });
		assert.equal(repository.git('log', '-1', '--format=%B').trim(), 'Tytuł\n\n# to nie komentarz\n--amend');
		assert.deepEqual(repository.status(), ['?? nowy.txt']);
		await git('commit', { message: 'Reszta', all: true });
		assert.deepEqual(repository.status(), []);
	});

	it('poprawia ostatni commit, a bez opisu zostawia mu dotychczasowy', async () => {
		repository.write('a.txt', 'zmiana\n');
		repository.write('nowy.txt', 'x');
		await git('stage', { paths: ['a.txt'] });
		await git('commit', { message: undefined, all: false, amend: true });
		assert.equal(repository.git('log', '--format=%s').trim(), 'Początek');
		assert.equal(repository.git('show', 'HEAD:a.txt'), 'zmiana\n');
		await git('commit', { message: 'Inny opis', all: false, amend: true });
		assert.equal(repository.git('log', '--format=%s').trim(), 'Inny opis');
		assert.deepEqual(repository.status(), ['?? nowy.txt'], 'niewybrane zmiany zostały');
		await git('commit', { message: undefined, all: true, amend: true });
		assert.deepEqual(repository.status(), []);
		assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
	});

	it('działa w repozytorium bez commitów', async () => {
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

	it('zmiany zlecone naraz wykonuje po kolei', async () => {
		const names = Array.from({ length: 8 }, (_, i) => `plik-${i}.txt`);
		names.forEach(name => repository.write(name, name));
		await Promise.all(names.map(name => git('stage', { paths: [name] })));
		assert.deepEqual(
			repository.status(),
			names.map(name => `A  ${name}`),
		);
	});

	it('czeka, aż inny proces zwolni repozytorium', async () => {
		repository.write('a.txt', 'zmiana\n');
		fs.writeFileSync(file('.git/index.lock'), '');
		setTimeout(() => fs.rmSync(file('.git/index.lock')), 200);
		await git('stage', { paths: ['a.txt'] });
		assert.deepEqual(repository.status(), ['M  a.txt']);
	});

	describe('błędy', () => {
		it('mówi, dlaczego zaczep repozytorium odrzucił commit', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\necho "Testy nie przeszły" >&2\nexit 1\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await assert.rejects(git('commit', { message: 'x', all: true }), /Git: Testy nie przeszły/);
			assert.equal(repository.git('rev-list', '--count', 'HEAD').trim(), '1');
		});

		it('mówi, jak ustawić autora', async () => {
			repository.git('config', '--unset', 'user.email');
			repository.write('a.txt', 'zmiana\n');
			await assert.rejects(git('commit', { message: 'x', all: true }), /Make sure you configure your "user.name" and "user.email" in git/);
		});

		it('commit przerwany z zewnątrz nie uchodzi za udany', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\nkill -KILL $PPID\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await assert.rejects(git('commit', { message: 'x', all: true }), /was stopped by SIGKILL/);
		});

		it('zaczep repozytorium może używać wzorców nazw plików', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\ntest "$(git ls-files "*.txt" | wc -l)" -eq 2\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await git('commit', { message: 'x', all: true });
		});

		it('zaczep repozytorium nie ma dostępu do terminala', async () => {
			repository.write('a.txt', 'zmiana\n');
			repository.write('.git/hooks/pre-commit', '#!/bin/sh\nif (: </dev/tty) 2>/dev/null; then echo "jest terminal" >&2; exit 1; fi\n');
			fs.chmodSync(file('.git/hooks/pre-commit'), 0o755);
			await git('commit', { message: 'x', all: true });
		});
	});

	describe('zaufanie', () => {
		/** Git uruchamia ten program przy każdym `git status`. */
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

		it('bez zgody nie uruchamia Gita, więc konfiguracja repozytorium niczego nie wykona', async () => {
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
			// Sprawdza samą pułapkę: po zgodzie Git ją uruchamia.
			await git('trust', { root: work });
			await status();
			assert.equal(fs.existsSync(mark), true);
		});

		it('zgoda dotyczy repozytorium, które widział użytkownik', async () => {
			untrusted();
			await assert.rejects(git('trust', { root }), /has changed/);
			assert.equal((await state()).kind, 'untrusted');
		});

		it('podmiana katalogu na dowiązanie do innego repozytorium wymaga nowej zgody', async () => {
			const trusted = work;
			untrusted();
			fs.rmSync(trusted, { recursive: true });
			fs.symlinkSync(work, trusted);
			assert.equal((await state(trusted)).kind, 'untrusted');
		});

		it('uszkodzone repozytorium nie prowadzi do nadrzędnego, o które nikt nie pytał', async () => {
			untrusted();
			const mark = createTrap(),
				inner = file('w srodku');
			fs.mkdirSync(path.join(inner, '.git'), { recursive: true });
			await connection.git('trust', { folder: inner, root: inner });
			assert.deepEqual(await state(inner), { kind: 'none' });
			assert.equal(fs.existsSync(mark), false);
		});

		it('pamięta zgodę w pliku, który czyta tylko użytkownik, a uszkodzonemu plikowi nie wierzy', async () => {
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

	describe('odrzuca niepoprawne polecenia', () => {
		const cases: [string, string, unknown][] = [
			['nieznane polecenie', 'gc', {}],
			['nazwa z prototypu obiektu', 'toString', {}],
			['brak argumentu', 'status', undefined],
			['względny katalog', 'status', { folder: 'repo' }],
			['pusta lista plików', 'stage', { paths: [] }],
			['ścieżka poza repozytorium', 'stage', { paths: ['../x'] }],
			['ścieżka z `..` w środku', 'clean', { paths: ['a/../../x'] }],
			['ścieżka bezwzględna', 'restore', { paths: ['/etc/passwd'] }],
			['pusta ścieżka', 'clean', { paths: [''] }],
			['cały katalog', 'clean', { paths: ['.'] }],
			['podkatalog', 'clean', { paths: ['src/'] }],
			['znak zerowy', 'stage', { paths: ['a\0b'] }],
			['ukośnik wsteczny', 'clean', { paths: ['a\\b'] }],
			['za długa ścieżka', 'stage', { paths: ['x'.repeat(5000)] }],
			['za dużo ścieżek', 'stage', { paths: Array.from({ length: 20_001 }, () => 'a') }],
			['pusty opis', 'commit', { message: ' \n', all: true }],
			['brak opisu nowego commita', 'commit', { all: true }],
			['pusty opis poprawianego commita', 'commit', { message: '', all: true, amend: true }],
			['za długi opis', 'commit', { message: 'x'.repeat(100_001), all: true }],
			['nieznana wersja', 'content', { path: 'a.txt', version: 'HEAD~1' }],
		];
		for (const [name, command, args] of cases) {
			it(name, async () => {
				const argument = args && { folder: work, ...args };
				await assert.rejects(connection.git(command as 'status', argument as { folder: string }));
			});
		}
	});
});
