/** Osobny proces: po odrzuceniu klient VS Code uznaje za stracone wszystkie swoje połączenia. */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect } from '../../src/client/connection.js';
import { product } from '../../src/upstream/remote.js';

describe('odrzucanie klientów', () => {
	let root: string, server: LocalServer;

	before(async () => {
		root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-auth-'));
		server = await startLocalServer(path.resolve('out/server.mjs'), path.join(root, 'data'));
	});
	after(async () => {
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
	});

	for (const [name, token] of [
		['bez tokenu', ''],
		['ze złym tokenem', 'f'.repeat(64)],
	] as const) {
		it(`odrzuca klienta ${name}`, () => assert.rejects(connect({ ...server, token, pathCaseSensitive: true }), /auth mismatch/));
	}

	it('odrzuca klienta z innej wersji programu', async () => {
		const mutable = product as { commit?: string },
			commit = mutable.commit!;
		mutable.commit = 'inna-wersja';
		try {
			await assert.rejects(connect({ ...server, pathCaseSensitive: true }), /version mismatch/);
		} finally {
			mutable.commit = commit;
		}
	});
});
