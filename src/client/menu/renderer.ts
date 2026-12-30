import type { MouseTarget } from '../terminal/mouse.js';
import { fit, withTarget, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import type { ListViewport } from '../workbench/list.js';

export interface MenuEntry {
	readonly id: string;
	readonly label: string;
	/** Położenie podkreślonej litery, która wybiera pozycję; -1, gdy jej nie ma. */
	readonly mnemonic: number;
	readonly keyLabel: string;
	readonly isEnabled: boolean;
	/** Pozycja włącza tryb, który jest teraz włączony. */
	readonly isChecked: boolean;
	/** Nad pozycją jest linia. */
	readonly startsGroup: boolean;
}

export const TITLE_BAR_ROWS = 1;
const BORDER = '│',
	LINE = '─';
/** Znak włączonego trybu. Miejsce na niego jest tylko w menu, w którym coś jest włączone. */
const CHECK_MARK = '✓ ',
	NO_MARK = ' ';
/** Odstęp między najdłuższą nazwą a skrótem. */
const GAP = 3;

/** Nazwa menu na pasku na górze okna. */
export interface TitleBarMenu {
	readonly name: string;
	readonly isOpen: boolean;
	readonly target: MouseTarget;
}

/** Nazwa ma po jednej spacji z każdej strony. */
const barMenuLabel = (name: string): string => ` ${name} `;
export const barMenuWidth = (name: string): number => cellWidth(barMenuLabel(name));

/** Pasek na górze okna: menu, a na środku nazwa pliku i katalogu. */
export function titleBar(theme: Theme, width: number, title: string, menus: readonly TitleBarMenu[]): Row {
	const bg = theme.color('titleBar.activeBackground'),
		fg = theme.color('titleBar.activeForeground'),
		open = {
			fg: theme.color('menubar.selectionForeground'),
			bg: theme.color('menubar.selectionBackground', 'titleBar.activeBackground'),
			selected: true,
		};
	const names = menus.flatMap(({ name, isOpen, target }) =>
			withTarget(highlightMnemonic(barMenuLabel(name), 1, isOpen ? open : { fg, bg }), target),
		),
		namesWidth = menus.reduce((sum, { name }) => sum + barMenuWidth(name), 0),
		// Tytuł jest na środku okna, a dłuższy zaczyna się zaraz za menu.
		text = ellipsize(sanitize(title), Math.max(0, width - namesWidth)),
		before = Math.max(0, Math.floor((width - cellWidth(text)) / 2) - namesWidth);
	return fit([...names, { text: ' '.repeat(before) + text, fg, bg }], width, bg);
}

export interface MenuState {
	readonly entries: readonly MenuEntry[];
	readonly focused: MenuEntry | undefined;
	readonly viewport: ListViewport;
	readonly target: (entry: MenuEntry) => MouseTarget;
}

/** Lista pozycji w ramce, najwyżej `maxRows` wierszy. */
export function menu(theme: Theme, { entries, focused, viewport, target }: MenuState, maxRows: number): Row[] {
	const bg = theme.color('menu.background'),
		border = theme.color('menu.border', 'menu.background'),
		labelWidth = Math.max(...entries.map(({ label }) => cellWidth(label))),
		keyWidth = Math.max(...entries.map(({ keyLabel }) => cellWidth(keyLabel))),
		markWidth = cellWidth(entries.some(({ isChecked }) => isChecked) ? CHECK_MARK : NO_MARK),
		innerWidth = markWidth + labelWidth + GAP + keyWidth + 1;
	const edge = (left: string, right: string): Row => [{ text: left + LINE.repeat(innerWidth) + right, fg: border, bg }];
	let focusedRow = 0;
	const lines = entries.flatMap((entry, i): Row[] => {
		const isFocused = entry === focused,
			row = entryRow(theme, entry, isFocused, { markWidth, labelWidth, innerWidth });
		if (isFocused) {
			focusedRow = i + entries.slice(0, i + 1).filter(({ startsGroup }) => startsGroup).length;
		}
		const side: Span = { text: BORDER, fg: border, bg };
		return [...(entry.startsGroup ? [edge('├', '┤')] : []), [side, ...withTarget(row, target(entry)), side]];
	});
	const visible = Math.min(lines.length, Math.max(1, maxRows - 2)),
		top = viewport.update(focusedRow, visible, lines.length);
	return [edge('┌', '┐'), ...lines.slice(top, top + visible), edge('└', '┘')];
}

interface MenuColumns {
	readonly markWidth: number;
	readonly labelWidth: number;
	readonly innerWidth: number;
}

function entryRow(theme: Theme, entry: MenuEntry, isFocused: boolean, { markWidth, labelWidth, innerWidth }: MenuColumns): Row {
	const bg = isFocused ? theme.color('menu.selectionBackground', 'menu.background') : theme.color('menu.background'),
		fg = entry.isEnabled
			? theme.color(isFocused ? 'menu.selectionForeground' : 'menu.foreground')
			: theme.color('disabledForeground', 'menu.background');
	const style = { fg, bg, selected: isFocused, dim: !entry.isEnabled },
		padding = ' '.repeat(labelWidth - cellWidth(entry.label) + GAP);
	return fit(
		[
			{ text: (entry.isChecked ? CHECK_MARK : NO_MARK).padEnd(markWidth), ...style },
			...highlightMnemonic(entry.label, entry.isEnabled ? entry.mnemonic : -1, style),
			{ text: `${padding}${entry.keyLabel} `, ...style },
		],
		innerWidth,
		bg,
	).map(span => ({ ...span, selected: isFocused }));
}

function highlightMnemonic(text: string, index: number, style: Omit<Span, 'text'>): Span[] {
	return index < 0
		? [{ ...style, text }]
		: [
				{ ...style, text: text.slice(0, index) },
				{ ...style, text: text[index]!, underline: true },
				{ ...style, text: text.slice(index + 1) },
			];
}
