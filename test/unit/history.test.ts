import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { layoutGraph, type GraphNode } from '../../src/client/scm/commitGraph.js';
import { HistoryList, type HistoryListContent, type HistoryRow } from '../../src/client/scm/commitList.js';
import { CommitPages } from '../../src/client/scm/commitPages.js';
import { GIT_HISTORY_PAGE, MAX_GIT_COMMITS } from '../../src/shared/limits.js';
import type { GitCommit, GitCommits, GitHead, GitRefName } from '../../src/shared/protocol.js';

const commit = (id: string, parents: readonly string[] = [], refs: readonly GitRefName[] = []): GitCommit => ({
	id,
	parents,
	message: `opis ${id}`,
	author: 'Tester',
	date: 0,
	refs,
});
const head = (values: Partial<GitHead> = {}): GitHead => ({
	kind: 'ready',
	root: '/repo',
	branch: 'main',
	tag: undefined,
	commit: undefined,
	upstream: undefined,
	remotes: [],
	operation: undefined,
	...values,
});
const text = (cells: GraphNode['cells']): string => cells.map(cell => cell.text).join('');

describe('commit graph', () => {
	const cases: [string, GitCommit[], string[]][] = [
		['simple history', [commit('c', ['b']), commit('b', ['a']), commit('a')], ['●', '●', '●']],
		[
			'branch merged with a separate commit',
			[commit('m', ['b', 'f']), commit('f', ['a']), commit('b', ['a']), commit('a')],
			['●╮', '│●', '●│', '●╯'],
		],
		['unmerged branch', [commit('b', ['a']), commit('f', ['a']), commit('a')], ['●', '│●', '●╯']],
		['two branches from one place', [commit('b', ['a']), commit('f', ['a']), commit('g', ['a']), commit('a')], ['●', '│●', '││●', '●┴╯']],
		[
			'a lane moves to a place that became free',
			[commit('b', ['a']), commit('f', ['a']), commit('g', ['c']), commit('a', ['x']), commit('c', ['x']), commit('x')],
			['●', '│●', '││●', '●┼╯', '│●', '●╯'],
		],
		[
			'commit merging three branches',
			[commit('m', ['b', 'f', 'g']), commit('g', ['a']), commit('f', ['a']), commit('b', ['a']), commit('a')],
			['●┬╮', '││●', '│●│', '●││', '●┴╯'],
		],
		[
			// This is how VS Code computes lanes: after a commit without a parent they start anew.
			'second branch without a common start',
			[commit('b', ['a']), commit('f'), commit('a')],
			['●', ' ●', '●'],
		],
	];
	for (const [name, commits, expected] of cases) {
		it(name, () =>
			assert.deepEqual(
				layoutGraph(commits, head({ commit: 'inny' })).map(({ cells }) => text(cells)),
				expected,
			),
		);
	}

	it('highlights the current commit, and its branch and the branch from the server have their own colors and come first', () => {
		const refs: GitRefName[] = [
			{ type: 'tag', name: 'v1' },
			{ type: 'remoteBranch', name: 'origin/main' },
			{ type: 'branch', name: 'main' },
		];
		const [node, parent] = layoutGraph(
			[commit('b', ['a'], refs), commit('a')],
			head({ commit: 'b', upstream: { remote: 'origin', name: 'main', ahead: 0, behind: 0 } }),
		);
		assert.deepEqual([node?.isCurrent, text(node!.cells), parent?.isCurrent], [true, '◉', false]);
		assert.deepEqual(
			node?.labels.map(({ name, color }) => `${name} ${color}`),
			['main scmGraph.historyItemRefColor', 'origin/main scmGraph.historyItemRemoteRefColor', 'v1 undefined'],
		);
		assert.deepEqual([text(node.passing), text(parent!.passing)], ['│', '']);
	});

	it('lays out the longest allowed history in a reasonable time', () => {
		const commits = Array.from({ length: MAX_GIT_COMMITS }, (_, i) =>
			commit(`${i}`, i % 3 === 0 ? [`${i + 1}`, `${i + 2}`] : [`${i + (i % 3 === 1 ? 2 : 1)}`]),
		);
		const start = performance.now();
		assert.equal(layoutGraph(commits, head()).length, MAX_GIT_COMMITS);
		assert.ok(performance.now() - start < 2_000);
	});
});

describe('history list', () => {
	let list: HistoryList;
	const nodes = layoutGraph([commit('c', ['b']), commit('b', ['a']), commit('a')], head({ commit: 'c' }));
	const content = (values: Partial<HistoryListContent> = {}): HistoryListContent => ({ nodes, note: undefined, hasMore: false, ...values });
	const label = (row: HistoryRow): string => {
		switch (row.kind) {
			case 'commit':
				return row.commit.id;
			case 'change':
				return `- ${row.change.path}`;
			case 'comparison':
				return row.range.label;
			case 'note':
				return `(${row.text})`;
			default:
				return row.kind;
		}
	};
	const labels = (): string[] => list.rows.map(label);
	const changes = (...paths: string[]): Parameters<HistoryList['setChanges']>[1] => ({
		changes: paths.map(path => ({ type: 'modified', path, originalPath: undefined })),
		isIncomplete: false,
	});
	const expandFocused = (...paths: string[]): void => {
		const row = list.focused;
		list.expand(row);
		list.setChanges(row, changes(...paths));
	};

	beforeEach(() => {
		list = new HistoryList({
			details: ({ commit: { message } }) => [message],
			loading: 'wczytywanie',
			noChanges: 'bez zmian',
			tooManyChanges: 'za dużo',
		});
		list.update(content());
	});

	it('starts with the newest commit, and the header is above it', () => {
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a'], 'c']);
		assert.equal(list.move(-1), true);
		assert.equal(list.move(-1), false);
		assert.equal(list.move(Infinity), true);
		assert.deepEqual([label(list.focused), list.move(1)], ['a', false]);
	});

	it('below an expanded commit shows the message and files, and the arrows skip the message', () => {
		list.expand(list.focused);
		assert.deepEqual(labels(), ['header', 'c', '(opis c)', '(wczytywanie)', 'b', 'a']);
		list.setChanges(list.focused, changes('x.txt', 'y.txt'));
		assert.deepEqual(labels(), ['header', 'c', '(opis c)', '- x.txt', '- y.txt', 'b', 'a']);
		assert.equal(list.lastChildIndex(list.focused), 4);
		list.move(1);
		assert.equal(label(list.focused), '- x.txt');
		list.move(-1);
		assert.equal(label(list.focused), 'c');
		list.focusFirstChild();
		list.move(1);
		list.focusParent();
		assert.equal(label(list.focused), 'c');
		list.collapse(list.focused);
		assert.deepEqual(labels(), ['header', 'c', 'b', 'a']);
	});

	it('tells about an error, no changes and too many files', () => {
		const row = list.focused;
		list.expand(row);
		list.setChanges(row, { error: 'nie da się' });
		assert.deepEqual(labels().slice(2, 4), ['(opis c)', '(nie da się)']);
		list.setChanges(row, changes());
		assert.equal(labels()[3], '(bez zmian)');
		list.setChanges(row, { changes: [], isIncomplete: true });
		assert.equal(labels()[4], '(za dużo)');
		list.collapse(row);
		list.setChanges(row, changes('x.txt'));
		assert.deepEqual(labels(), ['header', 'c', 'b', 'a'], 'a late result does not expand a collapsed commit');
	});

	it('after a refresh remembers the selected and expanded commit, and after a removed one selects the next', () => {
		expandFocused('x.txt');
		const newer = layoutGraph([commit('d', ['c']), ...nodes.map(node => node.commit)], head({ commit: 'd' }));
		list.update(content({ nodes: newer }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'd', 'c', '(opis c)', '- x.txt', 'b', 'a'], 'c']);
		list.update(content({ nodes: nodes.slice(1) }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'b', 'a'], 'a']);
		list.update(content({ nodes: [] }));
		assert.equal(label(list.focused), 'header');
	});

	it('after loading older commits selects the first of them', () => {
		list.update(content({ nodes: nodes.slice(0, 2), hasMore: true }));
		list.move(Infinity);
		assert.equal(label(list.focused), 'more');
		list.update(content({ hasMore: true }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a', 'more'], 'a']);
	});

	it('a comparison is above the commits and disappears on request', () => {
		const range = { original: 'a', modified: 'c', label: 'v1 ↔ c', sideLabels: ['v1', 'c'] } as const;
		list.setComparison(range);
		assert.deepEqual([labels().slice(0, 3), label(list.focused)], [['header', 'v1 ↔ c', '(wczytywanie)'], 'v1 ↔ c']);
		list.setChanges(list.focused, changes('x.txt'));
		list.update(content());
		assert.deepEqual(labels(), ['header', 'v1 ↔ c', '- x.txt', 'c', 'b', 'a']);
		list.setComparison(undefined);
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a'], 'c']);
	});

	it('collapsed leaves only the header', () => {
		list.setOpen(false);
		assert.deepEqual([labels(), list.isExpanded, list.isExpandedRow(list.focused)], [['header'], false, false]);
		list.setOpen(true);
		assert.deepEqual([labels().length, label(list.focused)], [4, 'header']);
	});

	it('another history starts again from the first commit', () => {
		list.move(1);
		list.clear();
		assert.deepEqual(labels(), ['header']);
		list.update(content());
		assert.equal(label(list.focused), 'c');
	});
});

describe('loading the history piece by piece', () => {
	/** Answers only when the test tells it to. */
	const createPages = (): {
		pages: CommitPages<GitCommit>;
		asked: number[];
		answer: (index: number, result: GitCommits | Error) => Promise<void>;
	} => {
		const asked: number[] = [],
			answers: ((result: GitCommits | Error) => void)[] = [];
		const load = (limit: number): Promise<GitCommits> => {
			asked.push(limit);
			return new Promise((resolve, reject) => answers.push(result => (result instanceof Error ? reject(result) : resolve(result))));
		};
		const answer = async (index: number, result: GitCommits | Error): Promise<void> => {
			answers[index]!(result);
			await new Promise(resolve => setImmediate(resolve));
		};
		return { pages: new CommitPages(load, () => undefined), asked, answer };
	};
	const result = (count: number, isIncomplete: boolean): GitCommits => ({
		commits: Array.from({ length: count }, (_, i) => commit(`${i}`)),
		isIncomplete,
	});

	it('every next piece is twice as large, up to the limit', async () => {
		const { pages, asked, answer } = createPages();
		void pages.reload();
		for (let i = 0; pages.hasMore || i === 0; i++) {
			await answer(i, result(1, true));
			void pages.loadMore();
		}
		assert.deepEqual(asked.slice(0, 3), [GIT_HISTORY_PAGE, GIT_HISTORY_PAGE * 2, GIT_HISTORY_PAGE * 4]);
		assert.equal(asked.at(-1), MAX_GIT_COMMITS);
		await answer(asked.length - 1, result(1, true));
		assert.deepEqual([pages.hasMore, pages.isCut], [false, true]);
	});

	it('does not start a second piece before the first one ends or when there are no older ones', async () => {
		const { pages, asked, answer } = createPages();
		void pages.reload();
		await answer(0, result(1, true));
		void pages.loadMore();
		void pages.loadMore();
		assert.equal(asked.length, 2);
		await answer(1, result(2, false));
		void pages.loadMore();
		assert.deepEqual([asked.length, pages.commits.length, pages.isLoading], [2, 2, false]);
	});

	it('only the answer to the last question counts', async () => {
		const { pages, answer } = createPages();
		void pages.reload();
		void pages.reload();
		await answer(1, result(2, false));
		await answer(0, result(1, false));
		assert.equal(pages.commits.length, 2);
	});

	it('after an error keeps what was there and gives the reason', async () => {
		const { pages, answer } = createPages();
		void pages.reload();
		await answer(0, result(2, false));
		void pages.reload();
		await answer(1, new Error('brak połączenia'));
		assert.deepEqual([pages.commits.length, pages.error, pages.isLoading], [2, 'brak połączenia', false]);
	});
});
