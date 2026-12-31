import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { serverUri } from '../../src/client/connection.js';
import type { Replacement } from '../../src/client/editor/document.js';
import { applyReplacements } from '../../src/client/search/diskReplace.js';
import { resultText } from '../../src/client/search/resultText.js';
import { FileResult, Match, SearchResults } from '../../src/client/search/searchResults.js';
import { Range } from '../../src/upstream/editor.js';
import type { ITextQuery, ITextSearchResult } from '../../src/upstream/textSearch.js';

const replacement = (line: number, column: number, expected: string, text: string): Replacement => ({
	range: new Range(line, column, line, column + expected.length),
	expected,
	text,
});

describe('replacing in text', () => {
	for (const [name, source, replacements, expected] of [
		['several in a line, in any order', 'a b a', [replacement(1, 5, 'a', 'xyz'), replacement(1, 1, 'a', '')], ' b xyz'],
		['byte order mark', '\ufeffa\na', [replacement(1, 1, 'a', 'b'), replacement(2, 1, 'a', 'b')], '\ufeffb\nb'],
		['a new line takes over the style of the file', 'a\r\nb', [replacement(2, 1, 'b', 'c\nd')], 'a\r\nc\r\nd'],
		['a lone carriage return does not end a line', 'a\rb\nc', [replacement(1, 3, 'b', 'x')], 'a\rx\nc'],
		['match in several lines', 'a\r\nb\r\nc', [replacement(1, 1, 'a\r\nb', 'x')], 'x\r\nc'],
		['empty match', 'ab', [replacement(1, 2, '', '-')], 'a-b'],
	] as const) {
		it(name, () => {
			const result = applyReplacements(source, replacements);
			assert.equal(result.text, expected);
			assert.equal(result.applied.length, replacements.length);
		});
	}

	for (const [name, replacements] of [
		['different content', [replacement(1, 1, 'x', 'y')]],
		['line outside the file', [replacement(9, 1, 'a', 'y')]],
		['empty match outside the file', [replacement(9, 1, '', 'y')]],
		['column outside the line', [replacement(1, 90, 'a', 'y')]],
	] as const) {
		it(`skips: ${name}`, () => assert.deepEqual(applyReplacements('abc\nd', replacements), { text: 'abc\nd', applied: [] }));
	}

	it('skips a match overlapping the previous one', () => {
		const { text, applied } = applyReplacements('aaa', [replacement(1, 1, 'aa', 'b'), replacement(1, 2, 'aa', 'b')]);
		assert.equal(text, 'ba');
		assert.equal(applied.length, 1);
	});
});

describe('match', () => {
	/** A match of an expression in the given text, with a preview of whole lines, the way ripgrep returns it. */
	const find = (pattern: string, source: string, replace = '', preserveCase = false): Match => {
		const results = new SearchResults({ contentPattern: { pattern, isRegExp: true, isMultiline: pattern.includes('\\n') } } as ITextQuery);
		results.replaceString = replace;
		results.preserveCase = preserveCase;
		const { index, 0: text } = new RegExp(pattern, 'iu').exec(source)!;
		const position = (offset: number): [number, number] => {
			const before = source.slice(0, offset).split('\n');
			return [before.length - 1, before.at(-1)!.length];
		};
		const [startLineNumber, startColumn] = position(index),
			[endLineNumber, endColumn] = position(index + text.length);
		const range = { startLineNumber, startColumn, endLineNumber, endColumn };
		results.add({ resource: serverUri('/a.txt'), results: [{ previewText: source, rangeLocations: [{ source: range, preview: range }] }] });
		return results.allFiles[0]!.matches[0]!;
	};

	for (const [name, pattern, source, replace, expected] of [
		['ordinary text', 'kot', 'ma kot psa', 'lis', { expected: 'kot', text: 'lis' }],
		['groups', '(\\w+)=(\\d+)', 'x a=12 y', '$2:$1', { expected: 'a=12', text: '12:a' }],
		['lookahead', 'kot(?=ek)', 'jest kotek', '[$0]', { expected: 'kot', text: '[kot]' }],
		['lookbehind', '(?<=ma )kot', 'ma kot', 'lis', { expected: 'kot', text: 'lis' }],
		['several lines', 'a\\nb', 'xa\nby', '-', { expected: 'a\nb', text: '-' }],
		['several CRLF lines', 'a\\r?\\nb', 'xa\r\nby', '-', { expected: 'a\r\nb', text: '-' }],
		['new line in the replacement', 'a', 'a', 'b\\nc', { expected: 'a', text: 'b\nc' }],
	] as const) {
		it(`replaces: ${name}`, () => {
			const { expected: found, text } = find(pattern, source, replace).replacement;
			assert.deepEqual({ expected: found, text }, expected);
		});
	}

	it('preserves case', () => assert.equal(find('kot', 'KOT', 'lis', true).replaceString, 'LIS'));

	it('the preview is the first line of the match', () => {
		assert.deepEqual(find('a\\nb', 'xa\nby').excerpt, { before: 'x', inside: 'a', after: '' });
		assert.deepEqual(find('kot', 'ma kot psa').excerpt, { before: 'ma ', inside: 'kot', after: ' psa' });
		assert.equal(find('b+', `a${'b'.repeat(900)}`).excerpt.inside.length, 250, 'a long match is shortened');
	});

	it('as text for the clipboard has the number and column, and further lines just the number', () => {
		assert.equal(resultText(find('b', 'x\nabc')), '2,2: abc');
		assert.equal(resultText(find('b\\s+c', 'x\nab\r\n\r\ncd\ne')), '2,2: ab\n3:   \n4:   cd');
	});

	it('counts lines and columns from one, like the editor', () => assert.equal(find('b', 'x\nab').range().toString(), '[2,2 -> 2,3]'));
});

describe('list of results', () => {
	const query = { contentPattern: { pattern: 'a' } } as ITextQuery;
	/** A file with matches of "a" in successive lines. */
	const add = (results: SearchResults, path: string, count: number): void =>
		results.add({
			resource: serverUri(path),
			results: Array.from({ length: count }, (_, line) => ({
				previewText: 'a\n',
				rangeLocations: [{ source: range(line), preview: range(0) }],
			})),
		});
	const label = (item: FileResult | Match | undefined): string =>
		item instanceof Match ? `${item.file.resource.path}:${item.range().startLineNumber}` : (item?.resource.path ?? '');
	const create = (): SearchResults => {
		const results = new SearchResults(query);
		add(results, '/b.ts', 2);
		add(results, '/a/z.ts', 1);
		add(results, '/a.ts', 1);
		return results;
	};

	it('orders files by path and joins matches from the same file', () => {
		const results = create();
		add(results, '/b.ts', 3);
		assert.deepEqual(results.items.map(label), ['/a.ts', '/a.ts:1', '/b.ts', '/b.ts:1', '/b.ts:2', '/b.ts:3', '/a/z.ts', '/a/z.ts:1']);
	});

	it('after a removal selects the next line of the same kind, and at the end the last one', () => {
		const results = create();
		results.focus(results.items[1]);
		results.remove(results.focused!);
		assert.equal(label(results.focused), '/b.ts:1');
		results.focus(results.items.at(-1));
		results.remove(results.focused!);
		assert.equal(label(results.focused), '/b.ts:2');
		results.remove(...results.allFiles);
		assert.equal(results.focused, undefined);
	});

	it('refreshing a file keeps the selection and does not bring back removed ones', () => {
		const results = create(),
			file = results.fileAt(serverUri('/b.ts'))!,
			[first, second] = file.matches;
		results.remove(first!);
		results.focus(second);
		results.refresh(file, [{ previewText: 'a\n', rangeLocations: [0, 1, 2].map(line => ({ source: range(line), preview: range(0) })) }]);
		assert.deepEqual(file.matches.map(label), ['/b.ts:2', '/b.ts:3']);
		assert.equal(label(results.focused), '/b.ts:2');
	});

	/** The result of another search: matches of "a" at the given places, as new objects. */
	const found = (...places: readonly (readonly [line: number, column: number])[]): ITextSearchResult[] =>
		places.map(([line, column]) => ({
			previewText: `${' '.repeat(column)}a\n`,
			rangeLocations: [
				{
					source: { startLineNumber: line, startColumn: column, endLineNumber: line, endColumn: column + 1 },
					preview: { startLineNumber: 0, startColumn: column, endLineNumber: 0, endColumn: column + 1 },
				},
			],
		}));
	for (const [name, places, expected] of [
		['the next one in the same file', [[1, 0]], '/b.ts:2'],
		['the next one shifted within the same line', [[0, 7]], '/b.ts:1'],
		['a match in the next file when this one has no further ones', [], '/a/z.ts:1'],
	] as const) {
		it(`when a refresh removes the selected match, selects ${name}`, () => {
			const results = create(),
				file = results.fileAt(serverUri('/b.ts'))!;
			results.focus(file.matches[0]);
			results.refresh(file, found(...places));
			assert.equal(label(results.focused), expected);
		});
	}

	it('goes through matches also in collapsed files', () => {
		const results = create();
		for (const file of results.allFiles) {
			results.setExpanded(file, false);
		}
		const walk = (delta: 1 | -1, steps: number): string[] => Array.from({ length: steps }, () => label(results.moveToMatch(delta)));
		assert.deepEqual(walk(1, 5), ['/a.ts:1', '/b.ts:1', '/b.ts:2', '/a/z.ts:1', '/a.ts:1']);
		assert.deepEqual(walk(-1, 2), ['/a/z.ts:1', '/b.ts:2']);
		assert.equal(new SearchResults(query).moveToMatch(1), undefined);
	});
});

const range = (line: number): { startLineNumber: number; startColumn: number; endLineNumber: number; endColumn: number } => ({
	startLineNumber: line,
	startColumn: 0,
	endLineNumber: line,
	endColumn: 1,
});
