import type { GitCommit, GitHead, GitRefName } from '../../shared/protocol.js';
import {
	getHistoryItemIndex,
	historyItemRefColor,
	historyItemRemoteRefColor,
	toISCMHistoryItemViewModelArray,
	type ISCMHistoryItemRef,
	type ISCMHistoryItemViewModel,
} from '../../upstream/scmHistory.js';
import { subjectOf } from './messages.js';

/** A piece of the graph one cell wide. The color is an identifier from the theme. */
export interface GraphCell {
	readonly text: string;
	readonly color: string;
}
/** A branch or tag next to a commit. Without a color it is a place that the chosen history does not concern. */
export interface GraphLabel {
	readonly name: string;
	readonly color: string | undefined;
}
/** A commit together with its place in the graph. */
export interface GraphNode {
	readonly commit: GitCommit;
	/** The current branch is at it. */
	readonly isCurrent: boolean;
	readonly labels: readonly GraphLabel[];
	readonly cells: readonly GraphCell[];
	/** The column with the commit itself. */
	readonly circle: number;
	/** The lanes that run further down. They are visible next to the lines below the commit. */
	readonly passing: readonly GraphCell[];
}

const PREFIXES: Readonly<Record<GitRefName['type'], string>> = { branch: 'refs/heads/', remoteBranch: 'refs/remotes/', tag: 'refs/tags/' };
const refId = ({ type, name }: GitRefName): string => PREFIXES[type] + name;

/** Lays out commits in the graph. VS Code computes the lanes, colors and the order of labels. */
export function layoutGraph(commits: readonly GitCommit[], { branch, commit: revision, upstream }: GitHead): GraphNode[] {
	const reference = (ref: GitRefName, color: string): ISCMHistoryItemRef => ({ id: refId(ref), name: ref.name, color });
	const current: ISCMHistoryItemRef =
			branch === undefined
				? { id: revision ?? '', name: '', color: historyItemRefColor }
				: reference({ type: 'branch', name: branch }, historyItemRefColor),
		remote = upstream && reference({ type: 'remoteBranch', name: `${upstream.remote}/${upstream.name}` }, historyItemRemoteRefColor);
	const colors = new Map([current, ...(remote ? [remote] : [])].map(({ id, color }) => [id, color]));
	const items = commits.map(({ id, parents, message, refs }) => ({
		id,
		parentIds: [...parents],
		subject: subjectOf(message),
		message,
		references: refs.map(ref => ({ id: refId(ref), name: ref.name })),
	}));
	return toISCMHistoryItemViewModelArray(items, colors, { ...current, revision }, remote).map((item, i) => ({
		commit: commits[i]!,
		isCurrent: item.kind === 'HEAD',
		labels: (item.historyItem.references ?? []).map(({ name, color }) => ({ name, color })),
		cells: commitCells(item),
		circle: getHistoryItemIndex(item),
		passing: item.outputSwimlanes.map(({ color }) => ({ text: '│', color })),
	}));
}

const UP = 1,
	DOWN = 2,
	LEFT = 4,
	RIGHT = 8;
/** The character with lines going out in the given directions. The index is the sum of the directions. */
const LINES = ' ╵╷│╴╯╮┤╶╰╭├─┴┬┼';
const CURRENT_COMMIT = '◉',
	COMMIT = '●';

/** The same as what `renderSCMHistoryItemGraph` draws in SVG, but every lane has one cell. */
function commitCells(item: ISCMHistoryItemViewModel): GraphCell[] {
	const { inputSwimlanes: input, outputSwimlanes: output, historyItem } = item,
		circle = getHistoryItemIndex(item);
	const directions: number[] = [],
		colors: string[] = [];
	const draw = (column: number, lines: number, color: string): void => {
		directions[column] = (directions[column] ?? 0) | lines;
		colors[column] ??= color;
	};
	/** A line from the right column to the left. The vertical segments come first, because at a crossing they decide the color. */
	const horizontals: (() => void)[] = [];
	const connect = (from: number, to: number, color: string): void => {
		horizontals.push(() => {
			for (let column = to + 1; column < from; column++) {
				draw(column, LEFT | RIGHT, color);
			}
		});
	};
	let next = 0;
	input.forEach(({ id, color }, column) => {
		if (id === historyItem.id) {
			if (column === circle) {
				next++;
			} else {
				// A branch-off that started at this commit.
				draw(column, UP | LEFT, color);
				connect(column, circle, color);
			}
		} else if (id === output[next]?.id) {
			if (column === next) {
				draw(column, UP | DOWN, color);
			} else {
				// The lane moves to the left, because a place there became free.
				draw(column, UP | LEFT, color);
				draw(next, DOWN | RIGHT, color);
				connect(column, next, color);
			}
			next++;
		}
	});
	for (const parent of historyItem.parentIds.slice(1)) {
		const column = output.findLastIndex(({ id }) => id === parent);
		if (column > circle) {
			draw(column, LEFT | DOWN, output[column]!.color);
			connect(column, circle, output[column]!.color);
		}
	}
	horizontals.forEach(drawLine => drawLine());
	const cells = Array.from({ length: Math.max(directions.length, circle + 1) }, (_, column) => ({
		text: LINES[directions[column] ?? 0]!,
		color: colors[column] ?? historyItemRefColor,
	}));
	cells[circle] = {
		text: item.kind === 'HEAD' ? CURRENT_COMMIT : COMMIT,
		color: (output[circle] ?? input[circle])?.color ?? historyItemRefColor,
	};
	return cells;
}
