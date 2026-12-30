import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, serverUri, type ServerConnection } from '../../src/client/connection.js';
import { MAX_TEXT_MATCHES } from '../../src/shared/limits.js';
import type { FileSearchQuery, TextSearchEvent, TextSearchQuery } from '../../src/shared/protocol.js';
import { createSlowFolder } from '../slowFolder.js';
import { FileOperationError, FileOperationResult, VSBuffer } from '../../src/upstream/remote.js';

const SERVER = path.resolve('out/server.mjs');
const mode = (file: string): number => fs.statSync(file).mode & 0o777;
/** Katalog na innym dysku niż tymczasowy. Na macOS zwykle go nie ma. */
const otherDisk = ['/dev/shm', '/var/tmp', os.homedir()].find(folder => {
	try {
		fs.accessSync(folder, fs.constants.W_OK);
		return fs.statSync(folder).dev !== fs.statSync(os.tmpdir()).dev;
	} catch {
		return false;
	}
});

describe('serwer', () => {
	let root: string, data: string, work: string, server: LocalServer, connection: ServerConnection;
	const file = (name: string): string => path.join(work, name);

	before(async () => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-test-')));
		data = path.join(root, 'data');
		work = path.join(root, 'work');
		fs.mkdirSync(work);
		server = await startLocalServer(SERVER, data);
		connection = await connect({ ...server, pathCaseSensitive: true });
	});
	after(async () => {
		connection.dispose();
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('czyta i zapisuje pliki przez protokół VS Code', async () => {
		fs.writeFileSync(file('a.txt'), 'stara');
		const read = await connection.files.readFile(serverUri(file('a.txt')));
		assert.equal(read.value.toString(), 'stara');
		await connection.files.writeFile(serverUri(file('a.txt')), VSBuffer.fromString('nowa'));
		assert.equal(fs.readFileSync(file('a.txt'), 'utf8'), 'nowa');
	});

	it('zapis zachowuje uprawnienia, i-węzeł i dowiązanie', async () => {
		fs.writeFileSync(file('b.sh'), 'x', { mode: 0o750 });
		fs.symlinkSync('b.sh', file('link'));
		const inode = fs.statSync(file('b.sh')).ino;
		await connection.files.writeFile(serverUri(file('link')), VSBuffer.fromString('y'));
		assert.equal(fs.readFileSync(file('b.sh'), 'utf8'), 'y');
		assert.equal(fs.statSync(file('b.sh')).ino, inode);
		assert.equal(mode(file('b.sh')), 0o750);
		assert.ok(fs.lstatSync(file('link')).isSymbolicLink());
	});

	it('nowy plik respektuje umask użytkownika', async () => {
		await connection.files.writeFile(serverUri(file('nowy.txt')), VSBuffer.fromString('z'));
		fs.writeFileSync(file('wzor.txt'), '');
		assert.equal(mode(file('nowy.txt')), mode(file('wzor.txt')));
	});

	it('nowy plik ustawień może czytać tylko użytkownik', async () => {
		const settings = path.join(data, 'User/keybindings.json');
		await connection.files.writeFile(serverUri(settings), VSBuffer.fromString('[]'));
		assert.equal(mode(settings), 0o600);
		assert.equal(mode(path.dirname(settings)), 0o700);
		fs.chmodSync(settings, 0o640);
		await connection.files.writeFile(serverUri(settings), VSBuffer.fromString('[ ]'));
		assert.equal(mode(settings), 0o640, 'późniejszy wybór użytkownika zostaje');
	});

	it('odmawia nadpisania pliku zmienionego na dysku', async () => {
		fs.writeFileSync(file('c.txt'), 'pierwsza');
		const { etag, mtime } = await connection.files.readFile(serverUri(file('c.txt')));
		fs.writeFileSync(file('c.txt'), 'zmieniona przez kogoś innego');
		fs.utimesSync(file('c.txt'), new Date(), new Date(Date.now() + 5000));
		await assert.rejects(
			connection.files.writeFile(serverUri(file('c.txt')), VSBuffer.fromString('moja'), { etag, mtime }),
			error => error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_MODIFIED_SINCE,
		);
		assert.equal(fs.readFileSync(file('c.txt'), 'utf8'), 'zmieniona przez kogoś innego');
	});

	it('odmowa zapisu nie zmienia pliku i nie zostawia kopii', { skip: process.getuid?.() === 0 }, async () => {
		fs.writeFileSync(file('ro.txt'), 'tylko odczyt', { mode: 0o444 });
		await assert.rejects(connection.files.writeFile(serverUri(file('ro.txt')), VSBuffer.fromString('nie')));
		assert.equal(fs.readFileSync(file('ro.txt'), 'utf8'), 'tylko odczyt');
		assert.deepEqual(fs.readdirSync(path.join(data, 'recovery/pending')), []);
	});

	const remove = (name: string): Promise<void> => connection.files.del(serverUri(file(name)), { recursive: true });

	it('usuwa katalog od razu, bez przenoszenia go do wspólnego katalogu', async () => {
		fs.mkdirSync(file('usuwany/w/srodku'), { recursive: true });
		fs.writeFileSync(file('usuwany/w/srodku/tajne.txt'), 'tajne');
		const handle = fs.openSync(file('usuwany/w/srodku/tajne.txt'), 'r');
		try {
			await remove('usuwany');
			assert.equal(fs.fstatSync(handle).nlink, 0, 'pliku nie ma pod żadną nazwą');
		} finally {
			fs.closeSync(handle);
		}
		assert.ok(!fs.existsSync(file('usuwany')));
	});

	it('usuwa dowiązanie, a nie katalog, na który wskazuje', async () => {
		fs.mkdirSync(file('cel'));
		fs.writeFileSync(file('cel/a.txt'), 'zostaje');
		for (const name of ['do-celu', 'do-celu2']) {
			fs.symlinkSync('cel', file(name));
		}
		await remove('do-celu');
		await remove('do-celu2/');
		assert.deepEqual(
			fs.readdirSync(work).filter(name => name.startsWith('do-celu')),
			[],
		);
		assert.equal(fs.readFileSync(file('cel/a.txt'), 'utf8'), 'zostaje');
	});

	it('zgłasza błąd, gdy nie może usunąć', { skip: process.getuid?.() === 0 }, async () => {
		await assert.rejects(remove('nie-ma-takiego'));
		fs.mkdirSync(file('chroniony'));
		fs.writeFileSync(file('chroniony/a.txt'), '');
		fs.chmodSync(file('chroniony'), 0o500);
		try {
			await assert.rejects(remove('chroniony'), /EACCES|permission/i);
			assert.ok(fs.existsSync(file('chroniony/a.txt')));
		} finally {
			fs.chmodSync(file('chroniony'), 0o700);
		}
	});

	const move = async (from: string, to: string, overwrite = false): Promise<void> => {
		await connection.files.move(serverUri(file(from)), serverUri(file(to)), overwrite);
	};
	const isMoveConflict = (error: unknown): boolean =>
		error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_MOVE_CONFLICT;

	it('przenosi plik, katalog i samo dowiązanie', async () => {
		fs.mkdirSync(file('skad/w'), { recursive: true });
		fs.mkdirSync(file('dokad'));
		fs.writeFileSync(file('skad/w/a.txt'), 'raz', { mode: 0o640 });
		fs.symlinkSync('nie-ma', file('skad/zerwane'));
		const inode = fs.statSync(file('skad/w/a.txt')).ino;
		await move('skad', 'dokad/skad');
		assert.ok(!fs.existsSync(file('skad')));
		assert.equal(fs.statSync(file('dokad/skad/w/a.txt')).ino, inode);
		await move('dokad/skad/zerwane', 'dokad/zerwane');
		assert.equal(fs.readlinkSync(file('dokad/zerwane')), 'nie-ma');
	});

	it('zajęte miejsce zastępuje tylko na polecenie', async () => {
		fs.writeFileSync(file('nowy-m.txt'), 'nowy');
		fs.writeFileSync(file('stary-m.txt'), 'stary');
		await assert.rejects(move('nowy-m.txt', 'stary-m.txt'), isMoveConflict);
		assert.equal(fs.readFileSync(file('stary-m.txt'), 'utf8'), 'stary');
		await move('nowy-m.txt', 'stary-m.txt', true);
		assert.equal(fs.readFileSync(file('stary-m.txt'), 'utf8'), 'nowy');
		assert.ok(!fs.existsSync(file('nowy-m.txt')));
	});

	it('zmienia samą wielkość liter w nazwie', async () => {
		fs.writeFileSync(file('Litery.txt'), 'x');
		const insensitive = await connect({ ...server, pathCaseSensitive: !fs.existsSync(file('litery.TXT')) });
		try {
			await insensitive.files.move(serverUri(file('Litery.txt')), serverUri(file('litery.txt')));
		} finally {
			insensitive.dispose();
		}
		assert.ok(fs.readdirSync(work).includes('litery.txt'));
	});

	it('odmowa przeniesienia zostawia plik na miejscu', { skip: process.getuid?.() === 0 }, async () => {
		fs.mkdirSync(file('tylko-odczyt'), { mode: 0o500 });
		fs.writeFileSync(file('zostaje.txt'), 'raz');
		await assert.rejects(move('zostaje.txt', 'tylko-odczyt/zostaje.txt'), /EACCES|permission/i);
		assert.equal(fs.readFileSync(file('zostaje.txt'), 'utf8'), 'raz');
	});

	const copy = async (from: string, to: string): Promise<void> => {
		await connection.files.copy(serverUri(file(from)), serverUri(file(to)));
	};
	/** Uprawnienia razem z bitami `setuid` i `setgid`. */
	const fullMode = (path: string): number => fs.statSync(path).mode & 0o7777;

	it('kopiuje katalog z uprawnieniami i dowiązaniami, ale bez setuid', async () => {
		fs.mkdirSync(file('wzor/w'), { recursive: true });
		fs.mkdirSync(file('obok'));
		fs.chmodSync(file('wzor/w'), 0o700);
		for (const name of ['wzor/w/a.sh', 'obok/program']) {
			fs.writeFileSync(file(name), 'raz');
			fs.chmodSync(file(name), 0o4750);
		}
		fs.symlinkSync('../obok', file('wzor/link'));
		fs.symlinkSync('nie-ma', file('wzor/zerwane'));
		await copy('wzor', 'kopia');
		assert.equal(fs.readFileSync(file('kopia/w/a.sh'), 'utf8'), 'raz');
		assert.equal(fullMode(file('kopia/w')), 0o700);
		assert.equal(fullMode(file('kopia/w/a.sh')), 0o750, 'nikt nie uruchomi kopii z uprawnieniami użytkownika');
		assert.equal(fs.readlinkSync(file('kopia/link')), '../obok');
		assert.equal(fs.readlinkSync(file('kopia/zerwane')), 'nie-ma');
		assert.equal(fullMode(file('obok/program')), 0o4750, 'plik za dowiązaniem jest bez zmian');
		assert.equal(fullMode(file('wzor/w/a.sh')), 0o4750);
	});

	it('kopia nie zajmuje cudzego miejsca', async () => {
		fs.writeFileSync(file('k1.txt'), 'nowy');
		fs.writeFileSync(file('k2.txt'), 'stary');
		await assert.rejects(copy('k1.txt', 'k2.txt'), isMoveConflict);
		assert.equal(fs.readFileSync(file('k2.txt'), 'utf8'), 'stary');
	});

	it('potok w katalogu przerywa kopiowanie, zamiast zawiesić serwer, i nie zostawia niepełnej kopii', async () => {
		fs.mkdirSync(file('z-potokiem'));
		fs.writeFileSync(file('z-potokiem/a.txt'), 'raz');
		execFileSync('mkfifo', [file('z-potokiem/potok')]);
		await assert.rejects(copy('z-potokiem', 'z-potokiem-2'), /FIFO/);
		assert.deepEqual(
			fs.readdirSync(work).filter(name => name.startsWith('.term-code-') || name === 'z-potokiem-2'),
			[],
		);
	});

	describe('przenoszenie na inny dysk', { skip: otherDisk ? false : 'ten system nie ma drugiego dysku do zapisu' }, () => {
		let outside: string;
		before(() => {
			outside = fs.mkdtempSync(path.join(otherDisk!, 'tc-disk-'));
			fs.symlinkSync(outside, file('inny-dysk'));
		});
		after(() => fs.rmSync(outside, { recursive: true, force: true }));

		it('zachowuje dowiązania i uprawnienia, a źródło usuwa na miejscu', async () => {
			fs.mkdirSync(file('duzy/w'), { recursive: true });
			fs.writeFileSync(file('duzy/w/tajne.sh'), 'tajne', { mode: 0o750 });
			fs.writeFileSync(file('duzy/setuid'), '');
			fs.chmodSync(file('duzy/setuid'), 0o4755);
			fs.symlinkSync('w/tajne.sh', file('duzy/link'));
			fs.symlinkSync('nie-ma', file('duzy/zerwane'));
			const handle = fs.openSync(file('duzy/w/tajne.sh'), 'r');
			try {
				await move('duzy', 'inny-dysk/duzy');
				assert.equal(fs.fstatSync(handle).nlink, 0, 'źródła nie ma pod żadną nazwą');
			} finally {
				fs.closeSync(handle);
			}
			assert.equal(fs.readFileSync(path.join(outside, 'duzy/link'), 'utf8'), 'tajne');
			assert.equal(mode(path.join(outside, 'duzy/w/tajne.sh')), 0o750);
			assert.equal(fullMode(path.join(outside, 'duzy/setuid')), 0o755);
			assert.equal(fs.readlinkSync(path.join(outside, 'duzy/link')), 'w/tajne.sh');
			assert.equal(fs.readlinkSync(path.join(outside, 'duzy/zerwane')), 'nie-ma');
			assert.deepEqual(fs.readdirSync(outside), ['duzy'], 'bez pliku tymczasowego');
			assert.ok(!fs.existsSync(file('duzy')));
		});

		it('nieudana kopia znika, a źródło zostaje', { skip: process.getuid?.() === 0 }, async () => {
			fs.mkdirSync(file('czesciowy'));
			fs.writeFileSync(file('czesciowy/a.txt'), 'raz');
			fs.writeFileSync(file('czesciowy/b.txt'), 'dwa', { mode: 0o000 });
			await assert.rejects(move('czesciowy', 'inny-dysk/czesciowy'), /EACCES|permission/i);
			assert.deepEqual(fs.readdirSync(file('czesciowy')).sort(), ['a.txt', 'b.txt']);
			assert.ok(!fs.readdirSync(outside).some(name => name.startsWith('.') || name === 'czesciowy'));
		});
	});

	it('podaje katalog domowy, a nieznane polecenie odrzuca', async () => {
		assert.equal(await connection.environment('userHome', undefined), os.homedir());
		await assert.rejects(connection.environment('env' as 'userHome', undefined), /Nieznane polecenie/);
	});

	it('gniazdo, token i dane są dostępne tylko dla użytkownika', () => {
		const directory = path.dirname(server.socketPath);
		assert.equal(mode(directory), 0o700);
		assert.equal(mode(server.socketPath), 0o600);
		// `a` to gniazdo, przez które pyta o hasła Git.
		assert.deepEqual(fs.readdirSync(directory).sort(), ['a', 's'], 'plik tokenu powinien zniknąć po starcie');
		assert.equal(mode(data), 0o700);
		for (const log of fs.readdirSync(path.join(data, 'logs'))) {
			assert.equal(mode(path.join(data, 'logs', log)), 0o600);
		}
	});

	it('zniekształcone dane nie zatrzymują serwera', async () => {
		for (const payload of [
			Buffer.alloc(0),
			Buffer.from('GET'),
			Buffer.alloc(70_000, 0xff),
			Buffer.from('GET / HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n\xff\xff', 'latin1'),
		]) {
			await new Promise<void>(resolve => {
				const socket = net.createConnection(server.socketPath, () => {
					socket.end(payload);
				});
				socket
					.on('close', () => resolve())
					.on('error', () => undefined)
					.resume();
				setTimeout(() => socket.destroy(), 150);
			});
		}
		assert.ok(await connection.files.exists(serverUri(work)));
	});

	it('zachowuje niezapisaną treść dopiero dla następnego uruchomienia', async () => {
		await connection.recovery('preserve', { file: file('d.txt'), content: 'niezapisane' });
		assert.deepEqual(await connection.recovery('take', undefined), [], 'wpis działającego serwera nie jest pozostałością');
		const next = await startLocalServer(SERVER, path.join(root, 'data2'));
		await next.stop();
		fs.cpSync(path.join(data, 'recovery'), path.join(root, 'data2/recovery'), { recursive: true });
		const pending = path.join(root, 'data2/recovery/pending'),
			[entry] = fs.readdirSync(pending);
		fs.renameSync(path.join(pending, entry!), path.join(pending, `999999-${entry}`));
		const second = await startLocalServer(SERVER, path.join(root, 'data2'));
		const client = await connect({ ...second, pathCaseSensitive: true });
		const [recovered] = await client.recovery('take', undefined);
		assert.equal(recovered?.file, file('d.txt'));
		assert.equal(fs.readFileSync(recovered.copy, 'utf8'), 'niezapisane');
		assert.equal(mode(recovered.copy), 0o600);
		assert.deepEqual(await client.recovery('take', undefined), []);
		client.dispose();
		await second.stop();
	});

	describe('wyszukiwanie plików', () => {
		const folder = (): string => file('szukane');
		let nextList = 1;
		const SCOPE = {
			excludes: { '**/.git': true, '**/node_modules': true },
			useIgnoreFiles: true,
			useGlobalIgnoreFiles: false,
			useParentIgnoreFiles: false,
			followSymlinks: true,
		};
		const find = async (
			pattern: string,
			cacheKey = `test-${nextList++}`,
			scope: Partial<Omit<FileSearchQuery, 'pattern' | 'cacheKey'>> = {},
		): Promise<string[]> => {
			const query = { folder: folder(), ...SCOPE, ...scope, cacheKey };
			// Pierwsze zapytanie tylko wczytuje listę, tak jak szybkie otwieranie.
			await connection.search('files', { ...query, pattern: '' });
			return (await connection.search('files', { ...query, pattern })).paths;
		};

		before(() => {
			for (const [name, content] of Object.entries({
				'.gitignore': 'wynik/\n',
				'src/panel.ts': '',
				'src/panele/lista.ts': '',
				'dokumentacja/plan.md': '',
				'wynik/panel.ts': '',
				'node_modules/panel/index.js': '',
				'.git/panel': '',
				'src/zły\x1b[2J.ts': '',
			})) {
				fs.mkdirSync(path.dirname(path.join(folder(), name)), { recursive: true });
				fs.writeFileSync(path.join(folder(), name), content);
			}
			fs.symlinkSync('..', path.join(folder(), 'src/petla'));
		});

		it('dopasowuje w przybliżeniu, zaczyna od najlepszych i pomija wykluczone', async () => {
			assert.deepEqual(await find('panel'), ['src/panel.ts', 'src/panele/lista.ts']);
			assert.deepEqual(await find('pnl'), ['src/panel.ts', 'src/panele/lista.ts']);
			assert.deepEqual(await find('doku/plan'), ['dokumentacja/plan.md']);
			assert.deepEqual(await find('nie ma takiego'), []);
		});

		it('przekazuje nazwę ze znakami sterującymi bez zmian', async () => assert.deepEqual(await find('zły'), ['src/zły\x1b[2J.ts']));

		it('wykluczenia pochodzą z zapytania: warunek z sąsiednim plikiem, wyjątek i pliki ignorowane', async () => {
			const lista = 'src/panele/lista.ts',
				panel = 'src/panel.ts',
				ignored = 'wynik/panel.ts',
				library = 'node_modules/panel/index.js';
			fs.writeFileSync(path.join(folder(), 'src/panel.js'), '');
			try {
				const compiled = { ...SCOPE.excludes, '**/*.js': { when: '$(basename).ts' } };
				assert.deepEqual(await find('panel', undefined, { excludes: compiled }), [panel, lista]);
				assert.deepEqual(
					(await find('panel', undefined, { useIgnoreFiles: false })).sort(),
					['src/panel.js', panel, lista, ignored].sort(),
				);
				const excepted = { '**/.git': true, '**/*.ts': true, '!src/panele': true, '**/panel.js': true, '**/node_modules': true };
				assert.deepEqual(await find('panel', undefined, { excludes: excepted }), [lista]);
				assert.ok((await find('panel', undefined, { excludes: { '**/node_modules': false } })).includes(library));
			} finally {
				fs.rmSync(path.join(folder(), 'src/panel.js'));
			}
		});

		it('zakres obejmuje pliki ignorowane w katalogu nadrzędnym i dowiązania', async () => {
			const parent = file('zakres'),
				inner = path.join(parent, 'projekt');
			fs.mkdirSync(path.join(inner, '.git'), { recursive: true });
			fs.mkdirSync(path.join(parent, 'obok'));
			fs.writeFileSync(path.join(parent, '.ignore'), 'panel-a.ts\n');
			fs.writeFileSync(path.join(inner, 'panel-a.ts'), '');
			fs.writeFileSync(path.join(parent, 'obok/panel-b.ts'), '');
			fs.symlinkSync('../obok', path.join(inner, 'skrot'));
			const linked = 'skrot/panel-b.ts',
				search = async (scope: object): Promise<string[]> => (await find('panel', undefined, { folder: inner, ...scope })).sort();
			assert.deepEqual(await search({}), ['panel-a.ts', linked]);
			assert.deepEqual(await search({ useParentIgnoreFiles: true }), [linked]);
			assert.deepEqual(await search({ followSymlinks: false }), ['panel-a.ts']);
		});

		it('korzysta z wczytanej listy, dopóki klient jej nie zwolni', async () => {
			assert.deepEqual(await find('nowszy', 'lista'), []);
			fs.writeFileSync(path.join(folder(), 'nowszy.txt'), '');
			assert.deepEqual(await find('nowszy', 'lista'), []);
			await connection.search('forgetFiles', 'lista');
			assert.deepEqual(await find('nowszy', 'lista'), ['nowszy.txt']);
		});

		it('pomija katalog bez prawa odczytu', { skip: process.getuid?.() === 0 }, async () => {
			const locked = path.join(folder(), 'zamkniety');
			fs.mkdirSync(locked, { mode: 0o000 });
			try {
				assert.deepEqual(await find('panel', 'zamkniety'), ['src/panel.ts', 'src/panele/lista.ts']);
			} finally {
				fs.rmdirSync(locked);
			}
		});

		for (const [name, query] of [
			['względny katalog', { folder: 'src', pattern: '', cacheKey: 'a' }],
			['za długi wzorzec', { folder: '/', pattern: 'x'.repeat(5000), cacheKey: 'a' }],
			['niepoprawny klucz', { folder: '/', pattern: '', ...SCOPE, cacheKey: '../a' }],
			['brak zakresu', { folder: '/', pattern: '', cacheKey: 'a', excludes: {} }],
			['wykluczenia jako lista', { folder: '/', pattern: '', cacheKey: 'a', ...SCOPE, excludes: ['a'] }],
			['wykluczenie z warunkiem innego typu', { folder: '/', pattern: '', cacheKey: 'a', ...SCOPE, excludes: { a: { when: 1 } } }],
			['wykluczenie bez wartości', { folder: '/', pattern: '', cacheKey: 'a', ...SCOPE, excludes: { a: null } }],
			['brak pól', {}],
			['brak danych', undefined],
		] as const) {
			it(`odrzuca zapytanie: ${name}`, () => assert.rejects(connection.search('files', query as unknown as FileSearchQuery), /Niepoprawn/));
		}
	});

	describe('wyszukiwanie w treści', () => {
		const folder = (): string => file('tresc');
		const query = (changes: Partial<TextSearchQuery> = {}): TextSearchQuery => ({
			pattern: 'kot',
			isRegExp: false,
			isCaseSensitive: false,
			isWordMatch: false,
			isMultiline: false,
			folders: [{ path: folder(), excludes: { '**/node_modules': true } }],
			excludes: {},
			ignoreGlobCase: false,
			useIgnoreFiles: true,
			useGlobalIgnoreFiles: false,
			useParentIgnoreFiles: false,
			followSymlinks: true,
			charsPerLine: 1000,
			...changes,
		});
		const run = (args: TextSearchQuery): Promise<TextSearchEvent[]> =>
			new Promise(resolve => {
				const events: TextSearchEvent[] = [];
				const listener = connection.onSearchEvent(
					'text',
					args,
				)(event => {
					events.push(event);
					if (event.type !== 'files') {
						resolve(events);
						setImmediate(() => listener.dispose());
					}
				});
			});
		/** Trafienia jako `plik:wiersz:kolumna`, posortowane. */
		const find = async (changes: Partial<TextSearchQuery> = {}): Promise<string[]> => {
			const events = await run(query(changes));
			assert.equal(events.at(-1)?.type, 'done', JSON.stringify(events.at(-1)));
			return events
				.flatMap(event => (event.type === 'files' ? event.files : []))
				.flatMap(({ path: name, results }) =>
					results.flatMap(({ rangeLocations }) =>
						rangeLocations.map(({ source }) => `${path.relative(folder(), name)}:${source.startLineNumber}:${source.startColumn}`),
					),
				)
				.sort();
		};

		before(() => {
			for (const [name, content] of Object.entries({
				'.gitignore': 'wynik/\n',
				'a.txt': 'zażółć Kot i kot\nkotek\n',
				'src/b.ts': 'const kot = 1;\r\nconst pies = kot;\r\n',
				'src/zły\x1b[2J.ts': 'kot',
				'wynik/c.txt': 'kot',
				'node_modules/d.js': 'kot',
				'obraz.bin': 'kot\0kot',
			})) {
				fs.mkdirSync(path.dirname(path.join(folder(), name)), { recursive: true });
				fs.writeFileSync(path.join(folder(), name), content);
			}
			fs.symlinkSync('..', path.join(folder(), 'src/petla'));
		});

		const A = ['a.txt:0:13', 'a.txt:0:7', 'a.txt:1:0'],
			B = ['src/b.ts:0:6', 'src/b.ts:1:13'],
			CONTROL = 'src/zły\x1b[2J.ts:0:0';
		for (const [name, changes, expected] of [
			['tekst bez względu na wielkość liter', {}, [...A, ...B, CONTROL]],
			['wielkość liter', { isCaseSensitive: true, pattern: 'Kot' }, ['a.txt:0:7']],
			['całe słowa', { isWordMatch: true }, [...A.slice(0, 2), ...B, CONTROL]],
			['wyrażenie regularne', { isRegExp: true, pattern: '^k.t' }, ['a.txt:1:0', CONTROL]],
			['wyrażenie z wyprzedzeniem', { isRegExp: true, pattern: 'kot(?=ek)' }, ['a.txt:1:0']],
			['kilka wierszy', { isRegExp: true, isMultiline: true, pattern: 'kot\\nkotek' }, ['a.txt:0:13']],
			['tekst podobny do argumentu', { pattern: '--files' }, []],
			['znaki wyrażenia w zwykłym tekście', { pattern: 'k.t' }, []],
			['pliki włączone', { includes: ['**/*.ts', '**/*.ts/**'] }, [...B, CONTROL]],
			['pliki wykluczone', { excludes: { '**/*.ts': true } }, A],
			['wyjątek od wykluczonych', { excludes: { '**/*.ts': true, '!src/zły*': true } }, [...A, CONTROL]],
			['pliki ignorowane', { useIgnoreFiles: false }, [...A, ...B, CONTROL, 'wynik/c.txt:0:0']],
		] as const) {
			it(`znajduje: ${name}`, async () => assert.deepEqual(await find(changes), [...expected].sort()));
		}

		it('przeszukuje tylko podany katalog i jego wzorce', async () => {
			assert.deepEqual(await find({ folders: [{ path: folder(), includes: ['src', 'src/**'], excludes: { 'src/zły*': true } }] }), B);
		});

		it('skraca podgląd długiego wiersza i wskazuje w nim trafienie', async () => {
			fs.mkdirSync(file('dlugi'));
			fs.writeFileSync(file('dlugi/a.txt'), `${'x'.repeat(5000)}kot${'y'.repeat(5000)}`);
			const [event] = await run(query({ folders: [{ path: file('dlugi'), excludes: {} }], charsPerLine: 100 }));
			assert.ok(event?.type === 'files');
			const { previewText, rangeLocations } = event.files[0]!.results[0]!;
			assert.ok(previewText.length < 300);
			assert.equal(previewText.slice(rangeLocations[0]!.preview.startColumn, rangeLocations[0]!.preview.endColumn), 'kot');
		});

		it('kończy na limicie trafień i mówi o tym', async () => {
			fs.mkdirSync(file('duzo'));
			fs.writeFileSync(file('duzo/a.txt'), 'kot\n'.repeat(MAX_TEXT_MATCHES + 1));
			const events = await run(query({ folders: [{ path: file('duzo'), excludes: {} }] }));
			assert.deepEqual(events.at(-1), { type: 'done', limitHit: true, timedOut: false, warnings: [] });
			const count = events.flatMap(event => (event.type === 'files' ? event.files : [])).flatMap(({ results }) => results).length;
			assert.equal(count, MAX_TEXT_MATCHES);
		});

		it('przekazuje błąd wyrażenia, a następne zapytanie działa', async () => {
			const [event] = await run(query({ isRegExp: true, pattern: '(' }));
			assert.ok(event?.type === 'error');
			assert.match(event.message, /^Regex parse error/);
			assert.equal((await find()).length, 6);
		});

		for (const [name, changes] of [
			['względny katalog', { folders: [{ path: 'src', excludes: {} }] }],
			['katalog bez wykluczeń', { folders: [{ path: '/' }] }],
			['pusty tekst', { pattern: '' }],
			['za długi tekst', { pattern: 'x'.repeat(40_000) }],
			['wzorzec innego typu', { includes: [1] }],
			['za dużo wzorców', { excludes: Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`a${i}`, true])) }],
			['zakres innego typu', { followSymlinks: 'tak' }],
			['opcja innego typu', { isRegExp: 'tak' }],
			['za długi podgląd', { charsPerLine: 1e9 }],
			['ujemny podgląd', { charsPerLine: -1 }],
		] as const) {
			it(`odrzuca zapytanie: ${name}`, async () => {
				const events = await run({ ...query(), ...changes } as unknown as TextSearchQuery);
				assert.equal(events.length, 1);
				assert.ok(events[0]?.type === 'error' && events[0].message.startsWith('Niepoprawn'));
			});
		}

		it('przerywa program szukający, gdy klient przestaje nasłuchiwać', async () => {
			// Losowy, bo `ps` pokazuje także polecenia, które uruchomiły ten test.
			const pattern = `brak-${randomUUID()}`;
			const isSearching = (): boolean => execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }).includes(pattern);
			const until = async (condition: () => boolean): Promise<void> => {
				const deadline = Date.now() + 5_000;
				while (!condition()) {
					assert.ok(Date.now() < deadline, 'nie doczekano się zmiany');
					await new Promise(resolve => setTimeout(resolve, 5));
				}
			};
			createSlowFolder(file('wolne'));
			const listener = connection.onSearchEvent(
				'text',
				query({ pattern, folders: [{ path: file('wolne'), excludes: {} }] }),
			)(() => undefined);
			await until(isSearching);
			listener.dispose();
			await until(() => !isSearching());
		});
	});

	it('kończy pracę i sprząta, gdy klient zniknie', async () => {
		const other = await startLocalServer(SERVER, path.join(root, 'data3'));
		assert.ok(fs.existsSync(other.socketPath));
		await other.stop();
		assert.ok(!fs.existsSync(path.dirname(other.socketPath)));
	});
});
