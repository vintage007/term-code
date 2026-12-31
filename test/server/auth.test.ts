/** A separate process: after a rejection the VS Code client considers all its connections lost. */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect } from '../../src/client/connection.js';
import { product } from '../../src/upstream/remote.js';

describe('rejecting clients', () => {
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
		['without a token', ''],
		['with a wrong token', 'f'.repeat(64)],
	] as const) {
		it(`rejects a client ${name}`, () => assert.rejects(connect({ ...server, token, pathCaseSensitive: true }), /auth mismatch/));
	}

	it('rejects a client from another version of the program', async () => {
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
