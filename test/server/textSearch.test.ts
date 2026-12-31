import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { searchText } from '../../src/server/textSearch.js';
import type { TextSearchEvent } from '../../src/shared/protocol.js';
import { NullLogService } from '../../src/upstream/log.js';
import { createSlowFolder } from '../slowFolder.js';

/** The server looks for `rg` next to its own file, and here that is the test file. */
const binaries = path.join(import.meta.dirname, 'bin');

describe('search time limit', () => {
	const root = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-limit-'));
	before(() => fs.symlinkSync(path.resolve('out/bin'), binaries));
	after(() => {
		fs.rmSync(binaries);
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('ends the search and says that the results are incomplete', async () => {
		const folder = path.join(root, 'wolne');
		createSlowFolder(folder);
		const search = searchText(
			{
				pattern: 'nie ma',
				isRegExp: false,
				isCaseSensitive: false,
				isWordMatch: false,
				isMultiline: false,
				folders: [{ path: folder, excludes: {} }],
				excludes: {},
				ignoreGlobCase: false,
				useIgnoreFiles: true,
				useGlobalIgnoreFiles: false,
				useParentIgnoreFiles: false,
				followSymlinks: true,
				charsPerLine: 100,
			},
			new NullLogService(),
			50,
		);
		const event = await new Promise<TextSearchEvent>(resolve => search(resolve));
		assert.deepEqual(event, { type: 'done', limitHit: false, timedOut: true, warnings: [] });
	});
});
