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

/** Fragment grafu szeroki na jedną komórkę. Kolor to identyfikator z motywu. */
export interface GraphCell {
	readonly text: string;
	readonly color: string;
}
/** Gałąź lub tag przy commicie. Bez koloru jest to miejsce, którego nie dotyczy wybrana historia. */
export interface GraphLabel {
	readonly name: string;
	readonly color: string | undefined;
}
/** Commit razem z jego miejscem w grafie. */
export interface GraphNode {
	readonly commit: GitCommit;
	/** Na nim stoi bieżąca gałąź. */
	readonly isCurrent: boolean;
	readonly labels: readonly GraphLabel[];
	readonly cells: readonly GraphCell[];
	/** Kolumna, w której jest sam commit. */
	readonly circle: number;
	/** Tory, które biegną dalej w dół. Widać je obok wierszy pod commitem. */
	readonly passing: readonly GraphCell[];
}

const PREFIXES: Readonly<Record<GitRefName['type'], string>> = { branch: 'refs/heads/', remoteBranch: 'refs/remotes/', tag: 'refs/tags/' };
const refId = ({ type, name }: GitRefName): string => PREFIXES[type] + name;

/** Układa commity w grafie. Tory, kolory i kolejność etykiet liczy VS Code. */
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
/** Znak, z którego wychodzą kreski w podanych kierunkach. Indeks to suma kierunków. */
const LINES = ' ╵╷│╴╯╮┤╶╰╭├─┴┬┼';
const CURRENT_COMMIT = '◉',
	COMMIT = '●';

/** To samo, co `renderSCMHistoryItemGraph` rysuje w SVG, ale każdy tor ma jedną komórkę. */
function commitCells(item: ISCMHistoryItemViewModel): GraphCell[] {
	const { inputSwimlanes: input, outputSwimlanes: output, historyItem } = item,
		circle = getHistoryItemIndex(item);
	const directions: number[] = [],
		colors: string[] = [];
	const draw = (column: number, lines: number, color: string): void => {
		directions[column] = (directions[column] ?? 0) | lines;
		colors[column] ??= color;
	};
	/** Kreska z prawej kolumny do lewej. Pionowe odcinki są pierwsze, bo na skrzyżowaniu decydują o kolorze. */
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
				// Odgałęzienie, które zaczęło się w tym commicie.
				draw(column, UP | LEFT, color);
				connect(column, circle, color);
			}
		} else if (id === output[next]?.id) {
			if (column === next) {
				draw(column, UP | DOWN, color);
			} else {
				// Tor przesuwa się w lewo, bo zwolniło się tam miejsce.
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
