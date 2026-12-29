import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { columnAt, measure } from '../../src/client/editor/renderer.js';
import { ListViewport } from '../../src/client/workbench/list.js';

describe('widoczna część listy', () => {
	it('podąża za wyborem, dopóki kółko jej nie przewinie', () => {
		const viewport = new ListViewport();
		assert.equal(viewport.update(9, 5, 20), 5, 'tylko tyle, ile trzeba');
		viewport.scroll(6);
		assert.equal(viewport.update(9, 5, 20), 11, 'wybranej pozycji nie widać');
		viewport.scroll(100);
		assert.equal(viewport.update(9, 5, 20), 15, 'nie dalej niż do końca');
		viewport.scroll(-3);
		assert.equal(viewport.update(9, 5, 20), 12, 'bez zapasu z poprzedniego przewijania');
		viewport.follow();
		assert.equal(viewport.update(10, 5, 20), 10);
		viewport.scroll(-100);
		assert.equal(viewport.update(10, 5, 20), 0);
		viewport.reset();
		assert.equal(viewport.update(-1, 5, 3), 0);
	});
});

describe('kolumna w miejscu komórki', () => {
	const cases: [string, string, number[]][] = [
		['zwykły tekst', 'ab', [1, 2, 3, 3]],
		['tabulator', '\tx', [1, 1, 2, 2, 2, 3]],
		['szeroki znak', '字x', [1, 2, 2, 3]],
		['emoji z kilku znaków', '👨‍👩‍👧x', [1, 9, 9, 10]],
		['pusty wiersz', '', [1, 1]],
	];
	for (const [name, text, expected] of cases) {
		it(name, () => {
			assert.deepEqual(
				expected.map((_, cell) => columnAt(text, cell, 4)),
				expected,
			);
			assert.equal(columnAt(text, measure(text, 4), 4), text.length + 1, 'koniec tekstu');
		});
	}
});
