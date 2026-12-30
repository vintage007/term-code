import type { MouseTarget } from '../terminal/mouse.js';
import { fit, rowWidth, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import {
	historyItemHoverDefaultLabelBackground,
	historyItemHoverDefaultLabelForeground,
	historyItemHoverLabelForeground,
} from '../../upstream/scmHistory.js';
import type { GraphCell, GraphLabel, GraphNode } from './commitGraph.js';
import type { HistoryRow } from './commitList.js';
import * as messages from './messages.js';
import { changeRow, COLLAPSED, EXPANDED, rowBackground } from './renderer.js';

const BACKGROUND = 'sideBar.background';
/** W repozytorium z wieloma gałęziami tory zajęłyby cały pasek. */
const MAX_GRAPH_SHARE = 1 / 3,
	MAX_LABEL_SHARE = 1 / 3;
/** Autora widać, gdy zostaje na niego tyle miejsca. */
const MIN_AUTHOR_WIDTH = 6;
const MENU = '…';

export interface HistoryRowState {
	readonly isFocused: boolean;
	readonly hasListFocus: boolean;
	readonly isExpanded: boolean;
	/** Trwa wczytywanie starszych commitów. */
	readonly isLoading: boolean;
	/** Nazwa wybranej historii i to, co ją zmienia. */
	readonly scope: { readonly label: string; readonly target: MouseTarget };
	/** Znak, który otwiera menu commita bez prawego przycisku myszy. */
	readonly menuTarget: MouseTarget;
	/** Zamyka porównanie. */
	readonly closeTarget: MouseTarget;
}

/** Tyle komórek zostaje na opis obok torów. */
export const detailWidth = (width: number, { passing }: GraphNode): number =>
	width - Math.min(passing.length, maxGraphWidth(width)) - DETAIL_INDENT.length - 1;
const DETAIL_INDENT = '  ';
const maxGraphWidth = (width: number): number => Math.max(1, Math.floor(width * MAX_GRAPH_SHARE));

export function historyRow(theme: Theme, width: number, row: HistoryRow, state: HistoryRowState): Row {
	const bg = rowBackground(theme, state),
		fg = theme.color('sideBar.foreground');
	const span = (text: string, style: Partial<Span> = {}): Span => ({ text, fg, bg, ...style });
	const description = theme.color('descriptionForeground', BACKGROUND);
	const graph = (cells: readonly GraphCell[]): Row => [
		span(' '),
		...cells.slice(0, maxGraphWidth(width) - 1).map(({ text, color }) => span(text, { fg: theme.color(color, BACKGROUND) })),
	];
	/** Lewa część ustępuje miejsca prawej. */
	const line = (left: (available: number) => Row, right: Row = []): Row => {
		const available = Math.max(0, width - rowWidth(right));
		return [...fit(left(available), available, bg), ...right].map(part => ({ ...part, selected: part.selected ?? state.isFocused }));
	};
	switch (row.kind) {
		case 'header': {
			const { label, target } = state.scope,
				scope = ` ${ellipsize(sanitize(label), Math.floor(width * MAX_LABEL_SHARE))} `,
				header = { fg: theme.color('sideBarSectionHeader.foreground', BACKGROUND), bold: true };
			return line(() => [span(` ${state.isExpanded ? EXPANDED : COLLAPSED} GRAPH`, header)], [span(scope, { fg: description, target })]);
		}
		case 'comparison':
			return line(
				available => [span(ellipsize(` ${state.isExpanded ? EXPANDED : COLLAPSED} ${sanitize(row.range.label)}`, available))],
				[span(' × ', { target: state.closeTarget })],
			);
		case 'commit': {
			const { commit, cells, circle, isCurrent, labels } = row.node,
				shown = clip(cells, circle, maxGraphWidth(width) - 1);
			return line(
				available => {
					const lanes = [...graph(shown), span(' ')],
						subject = ellipsize(sanitize(messages.subjectOf(commit.message)), available - rowWidth(lanes)),
						rest = available - rowWidth(lanes) - cellWidth(subject) - 1;
					return [
						...lanes,
						span(subject, { bold: isCurrent }),
						...(rest >= MIN_AUTHOR_WIDTH ? [span(` ${ellipsize(sanitize(commit.author), rest)}`, { fg: description })] : []),
					];
				},
				[
					...labelSpans(theme, labels, Math.floor(width * MAX_LABEL_SHARE), span),
					...(state.isFocused ? [span(` ${MENU} `, { target: state.menuTarget })] : [span(' ')]),
				],
			);
		}
		case 'change': {
			const lanes = graph(row.passing);
			return line(() => [...lanes, ...changeRow(theme, width - rowWidth(lanes), row.change, { ...state, actions: [] })]);
		}
		case 'note':
			return line(() => [
				...graph(row.passing),
				span(`${DETAIL_INDENT}${sanitize(row.text)}`, { fg: row.isError ? theme.color('errorForeground', BACKGROUND) : description }),
			]);
		case 'more':
			return line(() => [span(`   ${state.isLoading ? messages.LOADING : messages.LOAD_MORE}`, { fg: description })]);
	}
}

/** Gdy tory się nie mieszczą, commit staje na ostatnim widocznym. */
function clip(cells: readonly GraphCell[], circle: number, width: number): readonly GraphCell[] {
	return cells.length <= width || circle < width ? cells : [...cells.slice(0, width - 1), cells[circle]!];
}

/** Pierwsza nazwa, a liczba zastępuje pozostałe. Wszystkie widać po rozwinięciu commita. */
function labelSpans(
	theme: Theme,
	[first, ...others]: readonly GraphLabel[],
	maxWidth: number,
	span: (text: string, style?: Partial<Span>) => Span,
): Row {
	if (!first) {
		return [];
	}
	const count = others.length ? ` +${others.length}` : '';
	return [
		span(' '),
		span(` ${ellipsize(sanitize(first.name), maxWidth - cellWidth(count) - 2)}${count} `, {
			fg: theme.color(first.color ? historyItemHoverLabelForeground : historyItemHoverDefaultLabelForeground, BACKGROUND),
			bg: theme.color(first.color ?? historyItemHoverDefaultLabelBackground, BACKGROUND),
		}),
	];
}
