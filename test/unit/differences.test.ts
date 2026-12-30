import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { decorate, findDifferences, findGaps } from '../../src/client/diff/differences.js';

const lines = (text: string): string[] => text.split('\n');
/** The ranges of lines before and after the change, e.g. `2-3 -> 2`. */
const summary = (original: string, modified: string): string[] =>
	findDifferences(lines(original), lines(modified)).map(difference =>
		[difference.original, difference.modified]
			.map(({ startLineNumber: start, endLineNumberExclusive: end, isEmpty }) =>
				isEmpty ? '-' : end - start === 1 ? `${start}` : `${start}-${end - 1}`,
			)
			.join(' -> '),
	);

describe('comparing files', () => {
	const cases: [string, string, string, string[]][] = [
		['no changes', 'a\nb\n', 'a\nb\n', []],
		['both empty', '', '', []],
		['changed line', 'a\nb\nc\n', 'a\nx\nc\n', ['2 -> 2']],
		['added lines', 'a\nc\n', 'a\nb1\nb2\nc\n', ['- -> 2-3']],
		['deleted line', 'a\nb\nc\n', 'a\nc\n', ['2 -> -']],
		['indentation alone', 'a\nb\n', 'a\n\tb\n', ['2 -> 2']],
		['new file', '', 'a\nb', ['- -> 1-2']],
		['deleted file', 'a\nb', '', ['1-2 -> -']],
	];
	for (const [name, original, modified, expected] of cases) {
		it(name, () => assert.deepEqual(summary(original, modified), expected));
	}

	it('aligns both sides with empty space', () => {
		const gaps = findGaps(findDifferences(lines('a\nb\nc\nd\ne\n'), lines('a\nx1\nx2\nx3\nc\ne\n')));
		assert.deepEqual(gaps, { original: [{ afterLine: 2, rows: 2 }], modified: [{ afterLine: 5, rows: 1 }] });
	});

	it('marks the lines and the changed parts in them', () => {
		const { original, modified } = decorate(findDifferences(lines('ten sam\nstary tekst\n'), lines('ten sam\nnowy tekst\ndodany\n')));
		const describeDecoration = ({ range, options }: (typeof original)[number]): string =>
			`${options.className} ${range.startLineNumber}-${range.endLineNumber}`;
		assert.equal(describeDecoration(original[0]!), 'line-delete 2-2');
		assert.ok(original.slice(1).every(({ options }) => options.className === 'char-delete'));
		assert.equal(describeDecoration(modified[0]!), 'line-insert 2-3');
		assert.ok(modified.length > 1 && modified.slice(1).every(({ options }) => options.className === 'char-insert'));
	});

	it('in very different files ends in a reasonable time', () => {
		const random = (seed: number): string[] =>
			Array.from({ length: 20_000 }, (_, i) => `${((i + 1) * seed * 7919) % 10_007} ${(i * seed) % 97} tekst`);
		const start = performance.now();
		assert.ok(findDifferences(random(3), random(5)).length > 0);
		assert.ok(performance.now() - start < 5_000);
	});
});
