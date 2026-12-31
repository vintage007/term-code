import type { MouseTarget } from '../terminal/mouse.js';
import { fit, withTarget, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import type { ListViewport } from '../workbench/list.js';

export interface MenuEntry {
	readonly id: string;
	readonly label: string;
	/** The position of the underlined letter that chooses the item; -1 when there is none. */
	readonly mnemonic: number;
	readonly keyLabel: string;
	readonly isEnabled: boolean;
	/** The item turns on a mode that is currently on. */
	readonly isChecked: boolean;
	/** There is a line above the item. */
	readonly startsGroup: boolean;
}

export const TITLE_BAR_ROWS = 1;
const BORDER = '│',
	LINE = '─';
/** The sign of a mode that is on. There is room for it only in a menu where something is on. */
const CHECK_MARK = '✓ ',
	NO_MARK = ' ';
/** The gap between the longest name and the shortcut. */
const GAP = 3;

/** The name of a menu on the bar at the top of the window. */
export interface TitleBarMenu {
	readonly name: string;
	readonly isOpen: boolean;
	readonly target: MouseTarget;
}

/** The name has one space on each side. */
const barMenuLabel = (name: string): string => ` ${name} `;
export const barMenuWidth = (name: string): number => cellWidth(barMenuLabel(name));

/** The bar at the top of the window: the menus, and in the middle the name of the file and folder. */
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
		// The title is in the middle of the window, and a longer one starts right after the menus.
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

/** A list of items in a frame, at most `maxRows` lines. */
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
