import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deletablePath } from '../../src/server/deletablePath.js';

describe('path to delete', () => {
	for (const file of ['/', '//', '/.', '/a/..', '/a/b/../../']) {
		it(`refuses ${file}`, () => assert.throws(() => deletablePath(file), /root folder cannot be deleted/));
	}
	it('removes a slash from the end, so that a link does not point to its target', () => assert.equal(deletablePath('/a/link/'), '/a/link'));
});
