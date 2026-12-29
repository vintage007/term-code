import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, serverUri, type ServerConnection } from '../../src/client/connection.js';
import type { FileSearchQuery } from '../../src/shared/protocol.js';
import { FileOperationError, FileOperationResult, VSBuffer } from '../../src/upstream/remote.js';

const SERVER = path.resolve('out/server.mjs');
const mode = (file: string): number => fs.statSync(file).mode & 0o777;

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

	it('gniazdo, token i dane są dostępne tylko dla użytkownika', () => {
		const directory = path.dirname(server.socketPath);
		assert.equal(mode(directory), 0o700);
		assert.equal(mode(server.socketPath), 0o600);
		assert.deepEqual(fs.readdirSync(directory), ['s'], 'plik tokenu powinien zniknąć po starcie');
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
		const find = async (pattern: string, cacheKey = `test-${nextList++}`): Promise<string[]> => {
			// Pierwsze zapytanie tylko wczytuje listę, tak jak szybkie otwieranie.
			await connection.search('files', { folder: folder(), pattern: '', cacheKey });
			return (await connection.search('files', { folder: folder(), pattern, cacheKey })).paths;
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
			['niepoprawny klucz', { folder: '/', pattern: '', cacheKey: '../a' }],
			['brak pól', {}],
			['brak danych', undefined],
		] as const) {
			it(`odrzuca zapytanie: ${name}`, () => assert.rejects(connection.search('files', query as unknown as FileSearchQuery), /Niepoprawn/));
		}
	});

	it('kończy pracę i sprząta, gdy klient zniknie', async () => {
		const other = await startLocalServer(SERVER, path.join(root, 'data3'));
		assert.ok(fs.existsSync(other.socketPath));
		await other.stop();
		assert.ok(!fs.existsSync(path.dirname(other.socketPath)));
	});
});
