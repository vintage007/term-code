import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { ActionLog } from '../../src/client/actionLog.js';
import { LOG_RETENTION_MS, MAX_LOG_ENTRY_LENGTH, MAX_LOG_FILE_BYTES, MAX_LOG_FOLDER_BYTES } from '../../src/shared/limits.js';
import { logEntry, LogFile } from '../../src/shared/log.js';
import { FileLogService, LogLevel } from '../../src/upstream/log.js';

const NOW = new Date(2026, 11, 31, 20, 30, 5, 123),
	DAY_MS = 24 * 60 * 60_000;

describe('log file', () => {
	let root: string, folder: string;
	const names = (): string[] => fs.readdirSync(folder).sort();
	const read = (name: string): string => fs.readFileSync(path.join(folder, name), 'utf8');
	const write = (message: string, now = NOW): string => {
		const log = new LogFile(folder, 'client', () => now);
		log.write('info', message);
		log.close();
		return read(names().at(-1)!);
	};
	/** A file whose last entry is this old. Sparse, so a large one takes no space. */
	const leave = (name: string, age: number, size = 0): void => {
		const file = path.join(folder, name),
			time = new Date(NOW.getTime() - age);
		fs.mkdirSync(folder, { recursive: true });
		fs.writeFileSync(file, '');
		fs.truncateSync(file, size);
		fs.utimesSync(file, time, time);
	};

	beforeEach(() => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-log-'));
		folder = path.join(root, 'logs');
	});
	afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

	it('has the local date and time in its name and in every entry, and only the user can read it', () => {
		assert.match(write('start'), /^2026-12-31T20:30:05\.123[+-]\d\d:\d\d \[info\] start\n$/);
		assert.deepEqual(names(), ['2026-12-31_20-30-05-client.log']);
		assert.equal(fs.statSync(path.join(folder, names()[0]!)).mode & 0o777, 0o600);
		assert.equal(fs.statSync(folder).mode & 0o777, 0o700);
	});

	it('programs started in the same second have separate files', () => {
		write('pierwszy');
		write('drugi');
		assert.deepEqual(names(), ['2026-12-31_20-30-05-client-2.log', '2026-12-31_20-30-05-client.log']);
		assert.match(read('2026-12-31_20-30-05-client.log'), /pierwszy/);
	});

	it('does not write to a link placed under its name', () => {
		const other = path.join(root, 'cudzy');
		fs.mkdirSync(folder);
		fs.writeFileSync(other, 'cudze');
		fs.symlinkSync(other, path.join(folder, '2026-12-31_20-30-05-client.log'));
		write('wpis');
		assert.equal(fs.readFileSync(other, 'utf8'), 'cudze');
	});

	it('deletes logs older than a week, also those from version 0.1.0, and nothing else', () => {
		const old = LOG_RETENTION_MS + 1;
		leave('2026-12-20_10-00-00-client.log', old);
		leave('2026-12-20_10-00-00-server-2.log', old);
		leave('2026-12-20T13-08-09-627Z-15417-server.log', old);
		leave('2026-12-24_21-00-00-server.log', LOG_RETENTION_MS - 1);
		leave('system.log', old);
		leave('2026-12-20_10-00-00-client.log.txt', old);
		write('start');
		assert.deepEqual(names(), [
			'2026-12-20_10-00-00-client.log.txt',
			'2026-12-24_21-00-00-server.log',
			'2026-12-31_20-30-05-client.log',
			'system.log',
		]);
	});

	it('keeps the folder within its size limit, starting from the oldest', () => {
		leave('2026-12-29_10-00-00-client.log', 2 * DAY_MS, MAX_LOG_FOLDER_BYTES / 2);
		leave('2026-12-30_10-00-00-client.log', DAY_MS, MAX_LOG_FOLDER_BYTES / 2 + 1);
		write('start');
		assert.deepEqual(names(), ['2026-12-30_10-00-00-client.log', '2026-12-31_20-30-05-client.log']);
	});

	it('starts another file on the next day and after reaching the size limit', () => {
		let now = NOW;
		const log = new LogFile(folder, 'server', () => now);
		log.write('info', 'dzisiaj');
		now = new Date(NOW.getTime() + 4 * 60 * 60_000);
		log.write('info', 'jutro');
		now = new Date(now.getTime() + 60_000);
		const entry = 'x'.repeat(MAX_LOG_ENTRY_LENGTH);
		for (let written = 0; written < MAX_LOG_FILE_BYTES; written += entry.length) {
			log.write('info', entry);
		}
		log.close();
		assert.deepEqual(names(), ['2026-12-31_20-30-05-server.log', '2027-01-01_00-30-05-server.log', '2027-01-01_00-31-05-server.log']);
		assert.ok(names().every(name => fs.statSync(path.join(folder, name)).size <= MAX_LOG_FILE_BYTES));
	});

	for (const [what, message, expected] of [
		['control sequences', 'a\x1b[31mb\x07\x9b\u2028', 'a\\u001b[31mb\\u0007\\u009b\\u2028\n'],
		['a text that pretends to be another entry', 'nazwa\n2026 [info] fałsz', 'nazwa\n\t2026 [info] fałsz\n'],
		[
			'a password in an address',
			"fatal: 'https://jan:taj@ne@host.pl/a.git' i ssh://git@host/b",
			"fatal: 'https://***@host.pl/a.git' i ssh://***@host/b\n",
		],
		['a very long entry', 'x'.repeat(MAX_LOG_ENTRY_LENGTH + 5), `${'x'.repeat(MAX_LOG_ENTRY_LENGTH)}… (5 more characters)\n`],
		['details', logEntry('plik', { path: '/a\n"b"', nic: undefined }), 'plik {"path":"/a\\n\\"b\\""}\n'],
	] as const) {
		it(`writes safely ${what}`, () => assert.equal(write(message).replace(/^\S+ \[info\] /, ''), expected));
	}

	it('accepts an error in place of a text at every level', () => {
		const log = new FileLogService(folder, 'client', LogLevel.Trace);
		for (const level of ['trace', 'debug', 'info', 'warn', 'error'] as const) {
			log[level](new Error(`błąd ${level}`) as unknown as string);
			assert.match(read(names()[0]!), new RegExp(`\\[${level}\\] Error: błąd ${level}\n\tat|\\[${level}\\] Error: błąd ${level}\n\t +at`));
		}
		log.dispose();
	});

	it('says why it does not work, and works again when it can', () => {
		fs.writeFileSync(folder, 'to nie katalog');
		const log = new LogFile(folder, 'client', () => NOW);
		log.write('info', 'stracony');
		assert.match(log.failure!, /EEXIST|ENOTDIR/);
		fs.rmSync(folder);
		log.write('info', 'zapisany');
		log.close();
		assert.equal(log.failure, undefined);
		assert.match(read(names()[0]!), /zapisany/);
	});
});

describe('action log', () => {
	let folder: string, log: ActionLog;
	const entries = (): string[] =>
		fs
			.readFileSync(path.join(folder, fs.readdirSync(folder)[0]!), 'utf8')
			.trim()
			.split('\n')
			.map(line => line.replace(/^\S+ /, '').replace(/"ms":\d+/, '"ms":0'));
	const fail = (): Promise<never> => Promise.reject(new Error('Unable to read file (Canceled: Canceled)'));

	beforeEach(() => {
		folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-log-'));
		log = new ActionLog(new FileLogService(folder, 'client', LogLevel.Info));
	});
	afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

	it('contains failures as warnings and errors while the program works', async () => {
		await assert.rejects(log.command('save', undefined, fail));
		log.notification('error', 'Unable to read a.txt');
		assert.deepEqual(entries(), [
			'[info] command {"id":"save"}',
			'[warn] command failed {"id":"save","ms":0,"error":"Unable to read file (Canceled: Canceled)"}',
			'[error] notification {"message":"Unable to read a.txt"}',
		]);
	});

	it('does not call an error what quitting interrupted', async () => {
		const command = assert.rejects(log.command('save', undefined, fail));
		log.quitting();
		await command;
		log.notification('error', 'Unable to read a.txt');
		assert.deepEqual(entries(), [
			'[info] command {"id":"save"}',
			'[info] command cancelled {"id":"save","ms":0}',
			'[info] interrupted by quitting {"message":"Unable to read a.txt"}',
		]);
	});
});
