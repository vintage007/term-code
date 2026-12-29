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

describe('zamiana w tekście', () => {
	for (const [name, source, replacements, expected] of [
		['kilka w wierszu, w dowolnej kolejności', 'a b a', [replacement(1, 5, 'a', 'xyz'), replacement(1, 1, 'a', '')], ' b xyz'],
		['znacznik BOM', '\ufeffa\na', [replacement(1, 1, 'a', 'b'), replacement(2, 1, 'a', 'b')], '\ufeffb\nb'],
		['nowy wiersz przejmuje styl pliku', 'a\r\nb', [replacement(2, 1, 'b', 'c\nd')], 'a\r\nc\r\nd'],
		['samotny powrót karetki nie kończy wiersza', 'a\rb\nc', [replacement(1, 3, 'b', 'x')], 'a\rx\nc'],
		['trafienie w kilku wierszach', 'a\r\nb\r\nc', [replacement(1, 1, 'a\r\nb', 'x')], 'x\r\nc'],
		['puste trafienie', 'ab', [replacement(1, 2, '', '-')], 'a-b'],
	] as const) {
		it(name, () => {
			const result = applyReplacements(source, replacements);
			assert.equal(result.text, expected);
			assert.equal(result.applied.length, replacements.length);
		});
	}

	for (const [name, replacements] of [
		['inna treść', [replacement(1, 1, 'x', 'y')]],
		['wiersz poza plikiem', [replacement(9, 1, 'a', 'y')]],
		['puste trafienie poza plikiem', [replacement(9, 1, '', 'y')]],
		['kolumna poza wierszem', [replacement(1, 90, 'a', 'y')]],
	] as const) {
		it(`pomija: ${name}`, () => assert.deepEqual(applyReplacements('abc\nd', replacements), { text: 'abc\nd', applied: [] }));
	}

	it('pomija trafienie zachodzące na poprzednie', () => {
		const { text, applied } = applyReplacements('aaa', [replacement(1, 1, 'aa', 'b'), replacement(1, 2, 'aa', 'b')]);
		assert.equal(text, 'ba');
		assert.equal(applied.length, 1);
	});
});

describe('trafienie', () => {
	/** Trafienie wyrażenia w podanym tekście, z podglądem całych wierszy, tak jak zwraca je ripgrep. */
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
		['zwykły tekst', 'kot', 'ma kot psa', 'lis', { expected: 'kot', text: 'lis' }],
		['grupy', '(\\w+)=(\\d+)', 'x a=12 y', '$2:$1', { expected: 'a=12', text: '12:a' }],
		['wyprzedzenie', 'kot(?=ek)', 'jest kotek', '[$0]', { expected: 'kot', text: '[kot]' }],
		['cofnięcie', '(?<=ma )kot', 'ma kot', 'lis', { expected: 'kot', text: 'lis' }],
		['kilka wierszy', 'a\\nb', 'xa\nby', '-', { expected: 'a\nb', text: '-' }],
		['kilka wierszy CRLF', 'a\\r?\\nb', 'xa\r\nby', '-', { expected: 'a\r\nb', text: '-' }],
		['nowy wiersz w zamianie', 'a', 'a', 'b\\nc', { expected: 'a', text: 'b\nc' }],
	] as const) {
		it(`zamienia: ${name}`, () => {
			const { expected: found, text } = find(pattern, source, replace).replacement;
			assert.deepEqual({ expected: found, text }, expected);
		});
	}

	it('zachowuje wielkość liter', () => assert.equal(find('kot', 'KOT', 'lis', true).replaceString, 'LIS'));

	it('podgląd to pierwszy wiersz trafienia', () => {
		assert.deepEqual(find('a\\nb', 'xa\nby').excerpt, { before: 'x', inside: 'a', after: '' });
		assert.deepEqual(find('kot', 'ma kot psa').excerpt, { before: 'ma ', inside: 'kot', after: ' psa' });
		assert.equal(find('b+', `a${'b'.repeat(900)}`).excerpt.inside.length, 250, 'długie trafienie jest skrócone');
	});

	it('jako tekst do schowka ma numer i kolumnę, a dalsze wiersze sam numer', () => {
		assert.equal(resultText(find('b', 'x\nabc')), '2,2: abc');
		assert.equal(resultText(find('b\\s+c', 'x\nab\r\n\r\ncd\ne')), '2,2: ab\n3:   \n4:   cd');
	});

	it('liczy wiersze i kolumny od jedynki, jak edytor', () => assert.equal(find('b', 'x\nab').range().toString(), '[2,2 -> 2,3]'));
});

describe('lista wyników', () => {
	const query = { contentPattern: { pattern: 'a' } } as ITextQuery;
	/** Plik z trafieniami „a” w kolejnych wierszach. */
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

	it('układa pliki według ścieżek i łączy trafienia tego samego pliku', () => {
		const results = create();
		add(results, '/b.ts', 3);
		assert.deepEqual(results.items.map(label), ['/a.ts', '/a.ts:1', '/b.ts', '/b.ts:1', '/b.ts:2', '/b.ts:3', '/a/z.ts', '/a/z.ts:1']);
	});

	it('po usunięciu wybiera następny wiersz tego samego rodzaju, a na końcu ostatni', () => {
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

	it('odświeżenie pliku zachowuje wybór i nie przywraca usuniętych', () => {
		const results = create(),
			file = results.fileAt(serverUri('/b.ts'))!,
			[first, second] = file.matches;
		results.remove(first!);
		results.focus(second);
		results.refresh(file, [{ previewText: 'a\n', rangeLocations: [0, 1, 2].map(line => ({ source: range(line), preview: range(0) })) }]);
		assert.deepEqual(file.matches.map(label), ['/b.ts:2', '/b.ts:3']);
		assert.equal(label(results.focused), '/b.ts:2');
	});

	/** Wynik ponownego przeszukania: trafienia „a” w podanych miejscach, jako nowe obiekty. */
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
		['następne w tym samym pliku', [[1, 0]], '/b.ts:2'],
		['następne przesunięte w tym samym wierszu', [[0, 7]], '/b.ts:1'],
		['trafienie w następnym pliku, gdy w tym już nie ma dalszych', [], '/a/z.ts:1'],
	] as const) {
		it(`gdy odświeżenie usuwa wybrane trafienie, wybiera ${name}`, () => {
			const results = create(),
				file = results.fileAt(serverUri('/b.ts'))!;
			results.focus(file.matches[0]);
			results.refresh(file, found(...places));
			assert.equal(label(results.focused), expected);
		});
	}

	it('przechodzi po trafieniach także w zwiniętych plikach', () => {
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
