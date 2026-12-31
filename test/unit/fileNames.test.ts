import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cleanFileName, nextCopyName, validateFileName } from '../../src/client/files/fileNames.js';

const isTaken = (name: string): boolean => name === 'zajęta.txt';

describe('file names', () => {
	for (const [name, expected] of [
		['a.txt', undefined],
		['.ukryty', undefined],
		['katalog/plik.ts', undefined],
		['katalog/', undefined],
		['..a', undefined],
		['', /must be provided/],
		['   ', /must be provided/],
		['///', /must be provided/],
		['/etc/passwd', /cannot start with a slash/],
		['zajęta.txt', /already exists/],
		['zajęta.txt/', /already exists/],
		['..', /not valid/],
		['../obok.txt', /not valid/],
		['a/../../b', /not valid/],
		['a/./b', /not valid/],
		['x'.repeat(256), /not valid/],
	] as const) {
		it(`${JSON.stringify(name.slice(0, 20))}: ${expected ? 'error' : 'valid'}`, () => {
			const problem = validateFileName(name, isTaken);
			if (expected) {
				assert.match(problem!.message, expected);
				assert.ok(problem!.isError);
			} else {
				assert.equal(problem, undefined);
			}
		});
	}

	it('only warns about spaces at the edge', () => {
		assert.deepEqual(validateFileName(' a.txt', isTaken), {
			message: 'Leading or trailing whitespace detected in file or folder name.',
			isError: false,
		});
	});

	it('removes tabs from the edges and slashes from the end', () => assert.equal(cleanFileName('\ta b/c//'), 'a b/c'));
});

describe('names of copies', () => {
	// Cases from `fileActions.test.ts` in VS Code.
	for (const [name, isDirectory, expected] of [
		['test.js', false, 'test copy.js'],
		['test copy.js', false, 'test copy 2.js'],
		['test copy 005.js', false, 'test copy 6.js'],
		['test copy 9007199254740992.js', false, 'test copy 9007199254740992 copy.js'],
		['copy.js', false, 'copy copy.js'],
		['copy 2.js', false, 'copy 2 copy.js'],
		['test.', false, 'test copy.'],
		['.test', false, '.test copy'],
		['..test', false, '. copy.test'],
		['test copy 5', false, 'test copy 6'],
		['test', true, 'test copy'],
		['test.js', true, 'test.js copy'],
		['test.js copy 5', true, 'test.js copy 6'],
		['test copy 0', true, 'test copy'],
		['test copy 1', true, 'test copy 2'],
	] as const) {
		it(`${name} (${isDirectory ? 'folder' : 'file'}) -> ${expected}`, () => assert.equal(nextCopyName(name, isDirectory), expected));
	}
});
