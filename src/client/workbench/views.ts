import type { MouseTarget } from '../terminal/mouse.js';
import type { Span, Row } from '../terminal/screen.js';
import { fit, rowWidth, withTarget } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize, truncate } from '../terminal/text.js';
import type { RenderedView } from '../editor/renderer.js';
import type { Theme } from '../theme.js';
import type { IMatch, IQuickPickItem } from '../../upstream/quickInput.js';
import { isWithin, type ExplorerItem } from './explorer.js';

export const ACTIVITY_WIDTH = 4;
const BORDER = '│',
	ACTIVE_MARK = '▎',
	/** The dragged tab will go here. A different sign than next to the active one, because the terminal may have no colors. */
	DROP_MARK = '┃',
	DIRTY = '●',
	CLOSE = '×',
	EXPANDED = '⌄',
	COLLAPSED = '›';
const INDENT = 2;

export interface Activity {
	readonly icon: string;
	readonly isActive: boolean;
	readonly target: MouseTarget;
}
/** How many lines apart the icons on the activity bar are. */
const ACTIVITY_ROWS = 2;

export function activityBar(theme: Theme, rows: number, activities: readonly Activity[]): Row[] {
	const bg = theme.color('activityBar.background');
	return Array.from({ length: rows }, (_, y) => {
		const activity = y % ACTIVITY_ROWS ? undefined : activities[y / ACTIVITY_ROWS];
		const row = fit(
			activity
				? [
						{ text: activity.isActive ? ACTIVE_MARK : ' ', fg: theme.color('activityBar.activeBorder'), bg },
						{ text: activity.icon, fg: theme.color(activity.isActive ? 'activityBar.foreground' : 'activityBar.inactiveForeground'), bg },
					]
				: [],
			ACTIVITY_WIDTH,
			bg,
		);
		return activity ? withTarget(row, activity.target) : row;
	});
}

/** The width of the edge that separates the side bar from the editor. */
export const SIDE_BAR_BORDER_WIDTH = 1;

export function withSideBarBorder(theme: Theme, rows: readonly Row[]): Row[] {
	const border: Span = { text: BORDER, fg: theme.color('sideBar.border'), bg: theme.color('sideBar.background') };
	return rows.map(row => [...row, border]);
}

/** The name field in the file tree. */
export interface NameEditView {
	readonly item: ExplorerItem;
	readonly problem: { readonly message: string; readonly isError: boolean } | undefined;
	render(width: number): { readonly row: Row; readonly cursor: number | undefined };
}

export interface SideBarState {
	readonly title: string;
	/** The whole folder is selected, not one of the items. */
	readonly isRootFocused: boolean;
	readonly items: readonly ExplorerItem[];
	readonly focusedItem: ExplorerItem | undefined;
	readonly activePath: string | undefined;
	readonly hasFocus: boolean;
	readonly scrollTop: number;
	readonly edit: NameEditView | undefined;
	/** An item that was cut, i.e. is waiting to be pasted in another folder. */
	readonly cutItem: ExplorerItem | undefined;
	/** The folder that the dragged item will go to. It is highlighted together with its contents. */
	readonly dropFolder: ExplorerItem | undefined;
	/** What the mouse does on an item. Without an item: on the header and below the list. */
	readonly target: (item: ExplorerItem | undefined) => MouseTarget;
}

/** The header lines above the file list. */
export const SIDE_BAR_HEADER_ROWS = 2;
/** This much space is left for a name also in a deeply nested folder. */
const MIN_NAME_WIDTH = 12;

export function sideBar(theme: Theme, rows: number, width: number, state: SideBarState): RenderedView {
	const background = theme.color('sideBar.background'),
		foreground = theme.color('sideBar.foreground');
	const line = (text: string, style: Partial<Span> = {}): Row =>
		fit([{ text: ellipsize(sanitize(text), width), fg: foreground, bg: background, ...style }], width, style.bg ?? background);
	const { edit, dropFolder } = state,
		isRootDrop = dropFolder !== undefined && !dropFolder.parent,
		dropStyle = { bg: theme.color('list.dropBackground', 'sideBar.background'), selected: true },
		folderTarget = state.target(undefined),
		editY = edit ? state.items.indexOf(edit.item) - state.scrollTop : -1;
	let cursor: RenderedView['cursor'];
	const list = Array.from({ length: rows - SIDE_BAR_HEADER_ROWS }, (_, y): Row => {
		const item = state.items[state.scrollTop + y];
		if (!item) {
			return withTarget(line('', isRootDrop ? dropStyle : {}), folderTarget);
		}
		if (edit && y === editY) {
			const prefix = truncate(itemPrefix(item), Math.max(0, width - MIN_NAME_WIDTH)),
				field = edit.render(width - cellWidth(prefix));
			cursor = field.cursor === undefined ? undefined : { x: cellWidth(prefix) + field.cursor, y: SIDE_BAR_HEADER_ROWS + y };
			return [{ text: prefix, fg: foreground, bg: background }, ...field.row];
		}
		const isFocused = state.hasFocus && item === state.focusedItem,
			isActive = item.uri.path === state.activePath;
		const color = isFocused ? 'list.focusBackground' : isActive ? 'list.inactiveSelectionBackground' : undefined;
		const style = color
			? { bg: theme.color(color, 'sideBar.background'), selected: true }
			: dropFolder && isWithin(item, dropFolder)
				? dropStyle
				: {};
		return withTarget(line(itemPrefix(item) + item.name, { ...style, dim: item === state.cutItem }), state.target(item));
	});
	if (edit?.problem && editY >= 0) {
		const note = nameProblem(theme, width, edit.problem),
			// Below the field, or above it when there is no room below.
			start = editY + 1 + note.length <= list.length ? editY + 1 : editY - note.length;
		note.forEach((row, i) => {
			if (list[start + i]) {
				list[start + i] = row;
			}
		});
	}
	const isRootFocused = state.hasFocus && state.isRootFocused;
	return {
		rows: [
			...[
				line(' EXPLORER', { fg: theme.color('sideBarTitle.foreground') }),
				line(` ${EXPANDED} ${state.title.toUpperCase()}`, {
					fg: theme.color('sideBarSectionHeader.foreground'),
					bold: true,
					...(isRootFocused
						? { bg: theme.color('list.focusBackground', 'sideBar.background'), selected: true }
						: isRootDrop
							? dropStyle
							: {}),
				}),
			].map(row => withTarget(row, folderTarget)),
			...list,
		],
		cursor,
	};
}

const itemPrefix = ({ depth, isDirectory, isExpanded }: ExplorerItem): string =>
	`${' '.repeat(2 + depth * INDENT)}${isDirectory ? (isExpanded ? EXPANDED : COLLAPSED) : ' '} `;

function nameProblem(theme: Theme, width: number, { message, isError }: NonNullable<NameEditView['problem']>): Row[] {
	const kind = isError ? 'error' : 'warning',
		bg = theme.color(`inputValidation.${kind}Background`),
		fg = theme.color('sideBar.foreground');
	return wrap(sanitize(message), width - 2).map(text => fit([{ text: ` ${text}`, fg, bg, selected: true }], width, bg));
}

export interface Tab {
	readonly name: string;
	readonly isActive: boolean;
	readonly isDirty: boolean;
	readonly target: MouseTarget;
	/** The sign at the end of a tab that closes it. */
	readonly closeTarget: MouseTarget;
}

export interface TabStrip {
	readonly items: readonly Tab[];
	/** The empty space after the last tab. */
	readonly endTarget: MouseTarget;
	/** The dragged tab will go before the tab with this number, or after the last one when the number equals the number of tabs. */
	readonly dropBefore: number | undefined;
}

/** Tabs. If not all of them fit, the active one is always visible. */
export function tabs(theme: Theme, width: number, { items, endTarget, dropBefore }: TabStrip): Row {
	const strip = theme.color('editorGroupHeader.tabsBackground');
	const names = items.map(tab => `${sanitize(tab.name)} `),
		closeMark = (tab: Tab): string => `${tab.isDirty ? DIRTY : CLOSE} `;
	const first = firstVisible(
		items.map((tab, i) => names[i]! + closeMark(tab)),
		items.findIndex(tab => tab.isActive),
		width,
	);
	const dropMark = (bg: string): Span => ({ text: DROP_MARK, fg: theme.color('tab.dragAndDropBorder'), bg });
	const row = fit(
		[
			...items.slice(first).flatMap((tab, i): Row => {
				const bg = theme.color(tab.isActive ? 'tab.activeBackground' : 'tab.inactiveBackground'),
					style = {
						fg: theme.color(tab.isActive ? 'tab.activeForeground' : 'tab.inactiveForeground'),
						bg,
						selected: tab.isActive,
					};
				return withTarget(
					[
						first + i === dropBefore
							? dropMark(bg)
							: { text: tab.isActive ? ACTIVE_MARK : ' ', fg: theme.color('tab.activeBorderTop'), bg },
						{ ...style, text: names[first + i]! },
						{ ...style, text: closeMark(tab), target: tab.closeTarget },
					],
					tab.target,
				);
			}),
			...(dropBefore === items.length ? [dropMark(strip)] : []),
		],
		width,
		strip,
	);
	return withTarget(row, endTarget);
}

/** The bar starts from this tab, so that the active one fits on it. */
function firstVisible(labels: readonly string[], active: number, width: number): number {
	let first = 0;
	while (first < active && labels.slice(first, active + 1).reduce((sum, label) => sum + cellWidth(label) + 1, 0) > width) {
		first++;
	}
	return first;
}

export interface PanelTab {
	readonly name: string;
	readonly target: MouseTarget;
}

/** The panel header: the view name and the tabs of open terminals. */
export function panelHeader(theme: Theme, width: number, title: string, tabs: readonly PanelTab[], active: number): Row {
	const bg = theme.color('panel.background'),
		heading = ` ${title}  `,
		labels = tabs.map(({ name }, i) => ` ${i + 1}: ${sanitize(name)} `),
		first = firstVisible(labels, active, width - cellWidth(heading));
	return fit(
		[
			{ text: heading, fg: theme.color('panelTitle.activeForeground'), bg, bold: true },
			...labels.slice(first).flatMap((text, i): Row => {
				const isActive = first + i === active;
				return withTarget(
					[
						{ text: isActive ? ACTIVE_MARK : ' ', fg: theme.color('panelTitle.activeBorder'), bg },
						{ text, fg: theme.color(isActive ? 'panelTitle.activeForeground' : 'panelTitle.inactiveForeground'), bg, selected: isActive },
					],
					tabs[first + i]!.target,
				);
			}),
		],
		width,
		bg,
	);
}

export function breadcrumbs(theme: Theme, width: number, segments: readonly string[]): Row {
	const bg = theme.color('breadcrumb.background');
	return fit(
		[{ text: ellipsize(`  ${segments.map(sanitize).join(` ${COLLAPSED} `)}`, width), fg: theme.color('breadcrumb.foreground'), bg }],
		width,
		bg,
	);
}

export interface StatusBarItem {
	readonly text: string;
	readonly target: MouseTarget | undefined;
}
/** How many cells are left for a message before the information on the right starts to disappear. */
const MIN_STATUS_MESSAGE_WIDTH = 20;
/** The longest item on the left, e.g. a branch name, as a fraction of the window width. */
const MAX_STATUS_ITEM_SHARE = 0.35;

/** `left` are the permanent items before the message, and `right` the information about the editor. */
export function statusBar(
	theme: Theme,
	width: number,
	message: string,
	right: readonly string[],
	left: readonly StatusBarItem[] = [],
): Row {
	const bg = theme.color('statusBar.background'),
		fg = theme.color('statusBar.foreground');
	const start: Row = [
		{ text: ' >< ', fg: theme.color('statusBarItem.remoteForeground'), bg: theme.color('statusBarItem.remoteBackground') },
		...left.map(({ text, target }) => ({
			text: ` ${ellipsize(sanitize(text), Math.floor(width * MAX_STATUS_ITEM_SHARE))} `,
			fg,
			bg,
			target,
		})),
	];
	const available = width - rowWidth(start);
	// In a narrow terminal the rightmost information disappears first.
	let shown = [...right];
	const text = (): string => (shown.length ? `${shown.join('  ')} ` : '');
	while (shown.length && cellWidth(text()) + Math.min(cellWidth(message), MIN_STATUS_MESSAGE_WIDTH) > available) {
		shown = shown.slice(0, -1);
	}
	const messageWidth = Math.max(0, available - cellWidth(text()));
	return fit(
		[...start, ...fit([{ text: ellipsize(` ${sanitize(message)}`, messageWidth), fg, bg }], messageWidth, bg), { text: text(), fg, bg }],
		width,
		bg,
	);
}

export function welcome(theme: Theme, width: number, rows: number, shortcuts: readonly (readonly [string, string])[]): Row[] {
	const bg = theme.color('editor.background'),
		nameWidth = Math.max(...shortcuts.map(([name]) => name.length)),
		first = Math.max(0, Math.floor((rows - shortcuts.length) / 2));
	return Array.from({ length: rows }, (_, y) => {
		const shortcut = shortcuts[y - first];
		if (!shortcut) {
			return fit([], width, bg);
		}
		const text = `${shortcut[0].padStart(nameWidth)}   ${shortcut[1]}`;
		return fit(
			[{ text: ' '.repeat(Math.max(0, Math.floor((width - nameWidth * 2 - 3) / 2))) + text, fg: theme.color('descriptionForeground'), bg }],
			width,
			bg,
		);
	});
}

export type Severity = 'info' | 'error';
const SEVERITY = { info: ['ⓘ', 'notificationsInfoIcon.foreground'], error: ['⊗', 'notificationsErrorIcon.foreground'] } as const;
const MAX_NOTIFICATION_LINES = 6;

export function notification(theme: Theme, width: number, severity: Severity, message: string): Row[] {
	const bg = theme.color('notifications.background'),
		fg = theme.color('notifications.foreground'),
		[icon, color] = SEVERITY[severity];
	const lines = wrap(sanitize(message), width - 6).slice(0, MAX_NOTIFICATION_LINES);
	return box(
		theme,
		width,
		bg,
		lines.map((text, i) => [
			{ text: i === 0 ? ` ${icon} ` : '   ', fg: theme.color(color), bg },
			{ text, fg, bg },
		]),
	);
}

export interface DialogState {
	readonly message: string;
	/** Empty when the question alone is enough. */
	readonly detail: string;
	readonly buttons: readonly string[];
	readonly focusedButton: number;
	/** What the mouse does on the button with this number. */
	readonly buttonTarget: (index: number) => MouseTarget;
}

export function dialog(theme: Theme, width: number, { message, detail, buttons, focusedButton, buttonTarget }: DialogState): Row[] {
	const bg = theme.color('editorWidget.background'),
		fg = theme.color('editorWidget.foreground');
	const text = (value: string, bold: boolean): Row[] => wrap(sanitize(value), width - 6).map(line => [{ text: `  ${line}`, fg, bg, bold }]);
	const row = buttons.flatMap((label, i): Row => {
		const isFocused = i === focusedButton,
			name = isFocused ? 'button' : 'button.secondary';
		const background = theme.color(isFocused ? 'button.background' : 'button.secondaryBackground', 'editorWidget.background');
		return [
			{ text: '  ', fg, bg },
			{
				text: isFocused ? `[${label}]` : ` ${label} `,
				fg: theme.color(`${name}${isFocused ? '.f' : 'F'}oreground`),
				bg: background,
				bold: isFocused,
				selected: isFocused,
				target: buttonTarget(i),
			},
		];
	});
	return box(theme, width, bg, [[], ...text(message, true), [], ...(detail ? [...text(detail, false), []] : []), row, []]);
}

export interface QuickPickRow {
	readonly item: IQuickPickItem;
	/** The name of the group that starts with this item, e.g. "recently used". */
	readonly group: string | undefined;
}
export interface QuickPickState {
	readonly title: readonly Row[];
	readonly input: Row;
	/** A description of the keys in a window with buttons. */
	readonly buttons: string | undefined;
	readonly message: string | undefined;
	readonly rows: readonly QuickPickRow[];
	readonly activeItem: IQuickPickItem | undefined;
	readonly isLoading: boolean;
	readonly target: (item: IQuickPickItem) => MouseTarget;
}

/** The position of the text field in the frame of a selection list. */
export const QUICK_PICK_INPUT_X = 2;
/** The frame and the text field. */
export const QUICK_PICK_FRAME_ROWS = 3;
const QUICK_PICK_BACKGROUND = 'quickInput.background';

export function quickPickTitle(theme: Theme, width: number, title: string): Row[] {
	const bg = theme.color(QUICK_PICK_BACKGROUND);
	return wrap(sanitize(title), width - QUICK_PICK_INPUT_X * 2).map(text => [
		{ text: ` ${text}`, fg: theme.color('quickInput.foreground'), bg, bold: true },
	]);
}

export function quickPick(
	theme: Theme,
	width: number,
	{ title, input, buttons, message, rows, activeItem, isLoading, target }: QuickPickState,
): Row[] {
	const bg = theme.color(QUICK_PICK_BACKGROUND),
		innerWidth = width - 2;
	const note = (text: string, color: string): Row => [{ text: ellipsize(` ${sanitize(text)}`, innerWidth), fg: theme.color(color), bg }];
	return box(theme, width, bg, [
		...title,
		[{ text: ' ', fg: bg, bg }, ...input],
		...(buttons ? [note(buttons, 'descriptionForeground')] : []),
		...(message ? [note(message, 'editorWarning.foreground')] : []),
		...(isLoading ? [note('Searching...', 'descriptionForeground')] : []),
		...rows.map(row => withTarget(quickPickRow(theme, innerWidth, row, row.item === activeItem), target(row.item))),
	]);
}

function quickPickRow(theme: Theme, width: number, { item, group }: QuickPickRow, isActive: boolean): Row {
	const bg = theme.color(isActive ? 'quickInputList.focusBackground' : QUICK_PICK_BACKGROUND, QUICK_PICK_BACKGROUND),
		fg = theme.color(isActive ? 'quickInputList.focusForeground' : 'quickInput.foreground'),
		dim = isActive ? fg : theme.color('descriptionForeground', QUICK_PICK_BACKGROUND),
		matchColor = theme.color(isActive ? 'list.focusHighlightForeground' : 'list.highlightForeground', QUICK_PICK_BACKGROUND);
	const span = (text: string, color: string): Span => ({ text, fg: color, bg, selected: isActive });
	const right = [item.keybinding?.getLabel(), group].filter(Boolean).join('  ');
	const leftWidth = Math.max(0, width - cellWidth(right) - 2);
	const left = [
		span(' ', fg),
		...highlight(item.label, item.highlights?.label, span('', fg), matchColor),
		...(item.description ? [span('  ', dim), ...highlight(item.description, item.highlights?.description, span('', dim), matchColor)] : []),
	];
	const isCut = left.reduce((sum, { text }) => sum + cellWidth(text), 0) > leftWidth;
	return [
		...(isCut
			? [...fit(left, leftWidth - 1, bg), span('…', dim)]
			: fit(left, leftWidth, bg).map(part => ({ ...part, selected: isActive }))),
		span(` ${right} `, dim),
	];
}

/** Highlights the matched characters. The control character filter does not change the text length, so the positions stay correct. */
export function highlight(text: string, matches: readonly IMatch[] = [], style: Span, matchColor: string): Span[] {
	const clean = sanitize(text),
		spans: Span[] = [];
	let offset = 0;
	for (const { start, end } of matches) {
		spans.push({ ...style, text: clean.slice(offset, start) }, { ...style, text: clean.slice(start, end), fg: matchColor, bold: true });
		offset = end;
	}
	return [...spans, { ...style, text: clean.slice(offset) }].filter(span => span.text);
}

export function box(theme: Theme, width: number, bg: string, content: readonly Row[]): Row[] {
	const fg = theme.color('editorWidget.border'),
		edge = (left: string, right: string): Row => [{ text: left + '─'.repeat(width - 2) + right, fg, bg }];
	return [
		edge('┌', '┐'),
		...content.map((row): Row => [{ text: BORDER, fg, bg }, ...fit(row, width - 2, bg), { text: BORDER, fg, bg }]),
		edge('└', '┘'),
	];
}

/** Splits text into lines between words; words longer than a line are split in the middle. */
export function wrap(text: string, width: number): string[] {
	const lines: string[] = [''];
	for (let word of text.split(' ')) {
		while (cellWidth(word) > width) {
			const head = ellipsize(word, width).slice(0, -1);
			lines.push(head);
			word = word.slice(head.length);
		}
		const last = lines.at(-1)!;
		if (cellWidth(last) + cellWidth(word) + 1 <= width) {
			lines[lines.length - 1] = last ? `${last} ${word}` : word;
		} else {
			lines.push(word);
		}
	}
	return lines.filter((line, i) => line || i > 0);
}
