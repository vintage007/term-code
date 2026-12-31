import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { RecoveryStore } from '../../src/server/recovery.js';

describe('copies of unsaved files', () => {
	const HOST = encodeURIComponent(os.hostname());
	let directory: string;
	beforeEach(() => {
		directory = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-kopie-'));
	});
	afterEach(() => fs.rmSync(directory, { recursive: true, force: true }));

	/** An entry left by an earlier process. */
	const leave = (name: string): void => {
		const entry = path.join(directory, 'pending', name);
		fs.mkdirSync(entry, { recursive: true });
		fs.writeFileSync(path.join(entry, 'content'), 'treść');
		fs.writeFileSync(path.join(entry, 'path'), `/${name}`);
	};
	const taken = async (store = new RecoveryStore(directory)): Promise<string[]> => (await store.take()).map(({ file }) => file).sort();

	it('gives the copy of a process that had the same number, e.g. after a container restart', async () => {
		leave(`${process.pid}-a@${HOST}`);
		assert.deepEqual(await taken(), [`/${process.pid}-a@${HOST}`]);
		assert.deepEqual(await taken(), [], 'only once');
	});

	it('gives a copy from another container although a process with this number runs here', async () => {
		leave(`${process.ppid}-a@inny`);
		leave(`${process.ppid}-b`);
		assert.deepEqual(await taken(), [`/${process.ppid}-a@inny`, `/${process.ppid}-b`]);
	});

	it('does not touch a save in progress, its own or by another server on this computer', async () => {
		leave(`${process.ppid}-a@${HOST}`);
		const store = new RecoveryStore(directory),
			remove = await store.add('/plik', Buffer.from('nowa treść'));
		assert.deepEqual(await taken(store), []);
		await remove();
		assert.deepEqual(fs.readdirSync(path.join(directory, 'pending')), [`${process.ppid}-a@${HOST}`]);
	});
});
