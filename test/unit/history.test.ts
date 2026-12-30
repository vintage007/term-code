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

describe('graf commitów', () => {
	const cases: [string, GitCommit[], string[]][] = [
		['prosta historia', [commit('c', ['b']), commit('b', ['a']), commit('a')], ['●', '●', '●']],
		[
			'gałąź scalona osobnym commitem',
			[commit('m', ['b', 'f']), commit('f', ['a']), commit('b', ['a']), commit('a')],
			['●╮', '│●', '●│', '●╯'],
		],
		['niescalona gałąź', [commit('b', ['a']), commit('f', ['a']), commit('a')], ['●', '│●', '●╯']],
		[
			'dwie gałęzie z jednego miejsca',
			[commit('b', ['a']), commit('f', ['a']), commit('g', ['a']), commit('a')],
			['●', '│●', '││●', '●┴╯'],
		],
		[
			'tor przesuwa się na zwolnione miejsce',
			[commit('b', ['a']), commit('f', ['a']), commit('g', ['c']), commit('a', ['x']), commit('c', ['x']), commit('x')],
			['●', '│●', '││●', '●┼╯', '│●', '●╯'],
		],
		[
			'commit scalający trzy gałęzie',
			[commit('m', ['b', 'f', 'g']), commit('g', ['a']), commit('f', ['a']), commit('b', ['a']), commit('a')],
			['●┬╮', '││●', '│●│', '●││', '●┴╯'],
		],
		[
			// Tak liczy tory VS Code: po commicie bez rodzica zaczynają się od nowa.
			'druga gałąź bez wspólnego początku',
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

	it('wyróżnia bieżący commit, a jego gałąź i gałąź z serwera mają własne kolory i są pierwsze', () => {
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

	it('układa najdłuższą dozwoloną historię w rozsądnym czasie', () => {
		const commits = Array.from({ length: MAX_GIT_COMMITS }, (_, i) =>
			commit(`${i}`, i % 3 === 0 ? [`${i + 1}`, `${i + 2}`] : [`${i + (i % 3 === 1 ? 2 : 1)}`]),
		);
		const start = performance.now();
		assert.equal(layoutGraph(commits, head()).length, MAX_GIT_COMMITS);
		assert.ok(performance.now() - start < 2_000);
	});
});

describe('lista historii', () => {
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

	it('zaczyna od najnowszego commita, a wyżej jest nagłówek', () => {
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a'], 'c']);
		assert.equal(list.move(-1), true);
		assert.equal(list.move(-1), false);
		assert.equal(list.move(Infinity), true);
		assert.deepEqual([label(list.focused), list.move(1)], ['a', false]);
	});

	it('pod rozwiniętym commitem pokazuje opis i pliki, a strzałki pomijają opis', () => {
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

	it('mówi o błędzie, braku zmian i zbyt wielu plikach', () => {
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
		assert.deepEqual(labels(), ['header', 'c', 'b', 'a'], 'spóźniony wynik nie rozwija zwiniętego commita');
	});

	it('po odświeżeniu pamięta wybrany i rozwinięty commit, a po usuniętym wybiera następny', () => {
		expandFocused('x.txt');
		const newer = layoutGraph([commit('d', ['c']), ...nodes.map(node => node.commit)], head({ commit: 'd' }));
		list.update(content({ nodes: newer }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'd', 'c', '(opis c)', '- x.txt', 'b', 'a'], 'c']);
		list.update(content({ nodes: nodes.slice(1) }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'b', 'a'], 'a']);
		list.update(content({ nodes: [] }));
		assert.equal(label(list.focused), 'header');
	});

	it('po wczytaniu starszych commitów wybiera pierwszy z nich', () => {
		list.update(content({ nodes: nodes.slice(0, 2), hasMore: true }));
		list.move(Infinity);
		assert.equal(label(list.focused), 'more');
		list.update(content({ hasMore: true }));
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a', 'more'], 'a']);
	});

	it('porównanie jest nad commitami i znika na prośbę', () => {
		const range = { original: 'a', modified: 'c', label: 'v1 ↔ c', sideLabels: ['v1', 'c'] } as const;
		list.setComparison(range);
		assert.deepEqual([labels().slice(0, 3), label(list.focused)], [['header', 'v1 ↔ c', '(wczytywanie)'], 'v1 ↔ c']);
		list.setChanges(list.focused, changes('x.txt'));
		list.update(content());
		assert.deepEqual(labels(), ['header', 'v1 ↔ c', '- x.txt', 'c', 'b', 'a']);
		list.setComparison(undefined);
		assert.deepEqual([labels(), label(list.focused)], [['header', 'c', 'b', 'a'], 'c']);
	});

	it('zwinięta zostawia sam nagłówek', () => {
		list.setOpen(false);
		assert.deepEqual([labels(), list.isExpanded, list.isExpandedRow(list.focused)], [['header'], false, false]);
		list.setOpen(true);
		assert.deepEqual([labels().length, label(list.focused)], [4, 'header']);
	});

	it('inna historia zaczyna znowu od pierwszego commita', () => {
		list.move(1);
		list.clear();
		assert.deepEqual(labels(), ['header']);
		list.update(content());
		assert.equal(label(list.focused), 'c');
	});
});

describe('wczytywanie historii po kawałku', () => {
	/** Odpowiada dopiero na polecenie testu. */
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

	it('każdy następny kawałek jest dwa razy większy, aż do limitu', async () => {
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

	it('nie zaczyna drugiego kawałka przed końcem pierwszego ani gdy nie ma starszych', async () => {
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

	it('liczy się tylko odpowiedź na ostatnie pytanie', async () => {
		const { pages, answer } = createPages();
		void pages.reload();
		void pages.reload();
		await answer(1, result(2, false));
		await answer(0, result(1, false));
		assert.equal(pages.commits.length, 2);
	});

	it('po błędzie zostawia to, co było, i podaje powód', async () => {
		const { pages, answer } = createPages();
		void pages.reload();
		await answer(0, result(2, false));
		void pages.reload();
		await answer(1, new Error('brak połączenia'));
		assert.deepEqual([pages.commits.length, pages.error, pages.isLoading], [2, 'brak połączenia', false]);
	});
});
