import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deletablePath } from '../../src/server/deletablePath.js';

describe('ścieżka do usunięcia', () => {
	for (const file of ['/', '//', '/.', '/a/..', '/a/b/../../']) {
		it(`odmawia dla ${file}`, () => assert.throws(() => deletablePath(file), /root folder cannot be deleted/));
	}
	it('usuwa ukośnik z końca, żeby dowiązanie nie wskazywało celu', () => assert.equal(deletablePath('/a/link/'), '/a/link'));
});
