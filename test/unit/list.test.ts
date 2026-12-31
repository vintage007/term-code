import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { columnAt, measure } from '../../src/client/editor/renderer.js';
import { ListViewport } from '../../src/client/workbench/list.js';

describe('the visible part of the list', () => {
	it('follows the selection until the wheel scrolls it', () => {
		const viewport = new ListViewport();
		assert.equal(viewport.update(9, 5, 20), 5, 'only as much as needed');
		viewport.scroll(6);
		assert.equal(viewport.update(9, 5, 20), 11, 'the selected item is not visible');
		viewport.scroll(100);
		assert.equal(viewport.update(9, 5, 20), 15, 'no further than the end');
		viewport.scroll(-3);
		assert.equal(viewport.update(9, 5, 20), 12, 'without a remainder from the previous scrolling');
		viewport.follow();
		assert.equal(viewport.update(10, 5, 20), 10);
		viewport.scroll(-100);
		assert.equal(viewport.update(10, 5, 20), 0);
		viewport.reset();
		assert.equal(viewport.update(-1, 5, 3), 0);
	});
});

describe('column at a cell', () => {
	const cases: [string, string, number[]][] = [
		['ordinary text', 'ab', [1, 2, 3, 3]],
		['tab', '\tx', [1, 1, 2, 2, 2, 3]],
		['wide character', '字x', [1, 2, 2, 3]],
		['emoji of several characters', '👨‍👩‍👧x', [1, 9, 9, 10]],
		['empty line', '', [1, 1]],
	];
	for (const [name, text, expected] of cases) {
		it(name, () => {
			assert.deepEqual(
				expected.map((_, cell) => columnAt(text, cell, 4)),
				expected,
			);
			assert.equal(columnAt(text, measure(text, 4), 4), text.length + 1, 'end of the text');
		});
	}
});
