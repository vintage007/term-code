import type { GitChange, GitChangeType, GitFileChange } from '../../shared/protocol.js';
import type { MouseTarget } from '../terminal/mouse.js';
import { fit, rowWidth, withTarget, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import { isGroup, type ChangeGroup, type ChangeItem } from './changeList.js';
import { nameOf } from './messages.js';

const BACKGROUND = 'sideBar.background';
export const EXPANDED = '⌄',
	COLLAPSED = '›';

/** Litera za nazwą pliku i jej kolor, jak w `Resource` z rozszerzenia Git w VS Code. */
const DECORATIONS: Readonly<Record<GitChangeType, readonly [letter: string, color: string]>> = {
	modified: ['M', 'modified'],
	added: ['A', 'added'],
	deleted: ['D', 'deleted'],
	renamed: ['R', 'renamed'],
	copied: ['C', 'renamed'],
	typeChanged: ['T', 'modified'],
	untracked: ['U', 'untracked'],
	intentToAdd: ['A', 'added'],
	intentToRename: ['R', 'renamed'],
	bothDeleted: ['!', 'conflicting'],
	addedByUs: ['!', 'conflicting'],
	deletedByThem: ['!', 'conflicting'],
	addedByThem: ['!', 'conflicting'],
	deletedByUs: ['!', 'conflicting'],
	bothAdded: ['!', 'conflicting'],
	bothModified: ['!', 'conflicting'],
};
/** Kolory, które motyw podaje osobno dla zmian wybranych do commita. */
const STAGED_COLORS: ReadonlySet<string> = new Set(['modified', 'deleted']);
const DELETED: ReadonlySet<GitChangeType> = new Set(['deleted', 'bothDeleted', 'deletedByThem', 'deletedByUs']);

/** Znak, którego kliknięcie wykonuje działanie na wierszu. */
export interface RowAction {
	readonly label: string;
	readonly target: MouseTarget;
}

export interface ChangeRowState {
	readonly isFocused: boolean;
	/** Lista ma fokus, więc wybrany wiersz jest wyraźny. */
	readonly hasListFocus: boolean;
	readonly isExpanded: boolean;
	readonly actions: readonly RowAction[];
}

export function rowBackground(theme: Theme, { isFocused, hasListFocus }: Pick<ChangeRowState, 'isFocused' | 'hasListFocus'>): string {
	return theme.color(!isFocused ? BACKGROUND : hasListFocus ? 'list.focusBackground' : 'list.inactiveSelectionBackground', BACKGROUND);
}

/** Zmiana z listy albo z commita, który jest już w historii. */
export function changeRow(theme: Theme, width: number, item: ChangeItem | GitFileChange, state: ChangeRowState): Row {
	const bg = rowBackground(theme, state),
		fg = theme.color('sideBar.foreground');
	const span = (text: string, style: Partial<Span> = {}): Span => ({ text, fg, bg, ...style });
	const right = [
		...state.actions.flatMap(({ label, target }) => [span(' '), span(label, { target })]),
		...(isGroup(item) ? groupEnd(theme, item, span) : changeEnd(theme, item, span)),
	];
	const leftWidth = Math.max(0, width - rowWidth(right)),
		left = isGroup(item) ? groupStart(item, leftWidth, state, span) : changeStart(theme, item, leftWidth, span);
	return [...fit(left, leftWidth, bg), ...right].map(part => ({ ...part, selected: part.selected ?? state.isFocused }));
}

type SpanFactory = (text: string, style?: Partial<Span>) => Span;

const groupStart = ({ label }: ChangeGroup, width: number, { isExpanded }: ChangeRowState, span: SpanFactory): Row => [
	span(ellipsize(` ${isExpanded ? EXPANDED : COLLAPSED} ${label}`, width), { bold: true }),
];
const groupEnd = (theme: Theme, { changes }: ChangeGroup, span: SpanFactory): Row => [
	span(' '),
	span(` ${changes.length} `, { fg: theme.color('badge.foreground'), bg: theme.color('badge.background', BACKGROUND) }),
];

function changeStart(theme: Theme, change: GitFileChange, width: number, span: SpanFactory): Row {
	const name = ellipsize(`   ${sanitize(nameOf(change))}`, width),
		directory = change.path.slice(0, Math.max(0, change.path.lastIndexOf('/')));
	return [
		// Przekreślona ma być sama nazwa, a nie wcięcie przed nią.
		span(name.slice(0, 3)),
		span(name.slice(3), { strikethrough: DELETED.has(change.type) }),
		span(ellipsize(` ${sanitize(directory)}`, Math.max(0, width - cellWidth(name))), {
			fg: theme.color('descriptionForeground', BACKGROUND),
		}),
	];
}
function changeEnd(theme: Theme, { group, type }: GitFileChange & Partial<GitChange>, span: SpanFactory): Row {
	const [letter, color] = DECORATIONS[type],
		id = group === 'index' && STAGED_COLORS.has(color) ? `stage${color[0]!.toUpperCase()}${color.slice(1)}` : color;
	return [span(` ${letter} `, { fg: theme.color(`gitDecoration.${id}ResourceForeground`, BACKGROUND) })];
}

export interface ButtonState {
	readonly label: string;
	readonly hasFocus: boolean;
	/** Naciśnięcie teraz nic nie da, np. gdy nie ma zmian. */
	readonly isDimmed: boolean;
	readonly target: MouseTarget;
	/** Strzałka na końcu przycisku, która otwiera listę podobnych działań. */
	readonly menuTarget?: MouseTarget | undefined;
}

/** Przycisk na całą szerokość paska. Kursor terminala staje na nim, gdy ma fokus. */
export function wideButton(
	theme: Theme,
	width: number,
	{ label, hasFocus, isDimmed, target, menuTarget }: ButtonState,
): { row: Row; cursor: number } {
	const background = isDimmed ? 'button.secondaryBackground' : 'button.background',
		bg = theme.color(background, BACKGROUND),
		fg = theme.color(isDimmed ? 'button.secondaryForeground' : 'button.foreground'),
		margin: Span = { text: ' ', fg: bg, bg: theme.color(BACKGROUND) };
	const menu: Row = menuTarget
		? withTarget(
				[
					{ text: '│', fg: theme.color('button.separator', background), bg, selected: hasFocus },
					{ text: ` ${EXPANDED} `, fg, bg, selected: hasFocus },
				],
				menuTarget,
			)
		: [];
	const inner = width - 2 - rowWidth(menu),
		text = ellipsize(hasFocus ? `[${label}]` : label, inner),
		left = Math.floor((inner - cellWidth(text)) / 2);
	return {
		row: [
			margin,
			...fit([{ text: ' '.repeat(left) + text, fg, bg, bold: hasFocus, target }], inner, bg).map(span => ({
				...span,
				selected: hasFocus,
				target,
			})),
			...menu,
			margin,
		],
		cursor: 1 + left + (hasFocus ? 1 : 0),
	};
}
