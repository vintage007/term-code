import type { ResolvedKeybinding } from '../../upstream/commands.js';
import type { IKeybindingItemEntry } from '../../upstream/keybindings.js';
import { fit, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import { box, highlight, wrap } from '../workbench/views.js';

const BACKGROUND = 'editor.background';
/** How many commands with the same shortcut the recording window lists by name. */
const MAX_LISTED_COMMANDS = 3;

const WHEN_MIN_WIDTH = 90,
	WHEN_SHARE = 0.33;
const SOURCE_MIN_WIDTH = 60,
	SOURCE_WIDTH = 8;
const KEYBINDING_SHARE = 0.4,
	MAX_KEYBINDING_WIDTH = 28;

/** Column widths. In a narrow window "When" and "Source" disappear; this data of the selected shortcut is also below the list. */
interface Columns {
	readonly command: number;
	readonly keybinding: number;
	readonly when: number;
	readonly source: number;
}

function columnsFor(width: number): Columns {
	const when = width >= WHEN_MIN_WIDTH ? Math.floor(width * WHEN_SHARE) : 0,
		source = width >= SOURCE_MIN_WIDTH ? SOURCE_WIDTH : 0,
		rest = width - when - source,
		keybinding = Math.min(MAX_KEYBINDING_WIDTH, Math.floor(rest * KEYBINDING_SHARE));
	return { command: rest - keybinding, keybinding, when, source };
}

export function headerRow(theme: Theme, width: number): Row {
	const columns = columnsFor(width),
		bg = theme.color(BACKGROUND),
		title = (text: string): Row => [{ text, fg: theme.color('descriptionForeground'), bg, bold: true }];
	return [
		...cell(title('Command'), columns.command, bg),
		...cell(title('Keybinding'), columns.keybinding, bg),
		...cell(title('When'), columns.when, bg),
		...cell(title('Source'), columns.source, bg),
	];
}

export interface EntryRowState {
	readonly isFocused: boolean;
	/** The list has the focus, so the selected line stands out. */
	readonly hasListFocus: boolean;
}

export function entryRow(theme: Theme, width: number, entry: IKeybindingItemEntry, { isFocused, hasListFocus }: EntryRowState): Row {
	const { keybindingItem: item, commandLabelMatches, commandIdMatches, whenMatches, keybindingMatches } = entry,
		columns = columnsFor(width),
		bg = theme.color(!isFocused ? BACKGROUND : hasListFocus ? 'list.focusBackground' : 'list.inactiveSelectionBackground');
	const matchColor = theme.color('list.highlightForeground'),
		normal: Span = { text: '', fg: theme.color('foreground'), bg },
		dim: Span = { ...normal, fg: theme.color('descriptionForeground') };
	const command = item.commandLabel
		? [
				...highlight(item.commandLabel, commandLabelMatches, normal, matchColor),
				// The identifier only when it is what matches the search text, as in VS Code.
				...(commandIdMatches ? [{ ...normal, text: '  ' }, ...highlight(item.command, commandIdMatches, dim, matchColor)] : []),
			]
		: highlight(item.command, commandIdMatches, normal, matchColor);
	const keybinding: Span = {
		...normal,
		text: (item.keybinding as ResolvedKeybinding | undefined)?.getLabel() ?? '',
		...(keybindingMatches ? { fg: matchColor, bold: true } : {}),
	};
	return [
		...cell(command, columns.command, bg),
		...cell([keybinding], columns.keybinding, bg),
		...cell(highlight(item.when, whenMatches, dim, matchColor), columns.when, bg),
		...cell([{ ...dim, text: sourceOf(entry) }], columns.source, bg),
	].map(span => ({ ...span, selected: isFocused }));
}

/** The full data of the selected shortcut: it often does not fit in the columns. */
export function detailRows(theme: Theme, width: number, entry: IKeybindingItemEntry | undefined): Row[] {
	const item = entry?.keybindingItem;
	return [item ? `${item.command}  (${sourceOf(entry)})` : '', item?.when ? `when ${item.when}` : ''].map(text =>
		noteRow(theme, width, text),
	);
}

export interface Hint {
	readonly key: string;
	readonly text: string;
}

/** Key hints. Those that do not fit disappear from the end. */
export function hintRow(theme: Theme, width: number, hints: readonly Hint[]): Row {
	const bg = theme.color(BACKGROUND),
		row: Span[] = [];
	let used = 0;
	for (const { key, text } of hints.filter(hint => hint.key)) {
		const needed = cellWidth(key) + cellWidth(text) + 3;
		if (used + needed > width) {
			break;
		}
		used += needed;
		row.push(
			{ text: ` ${key}`, fg: theme.color('textLink.foreground'), bg, bold: true },
			{ text: ` ${text} `, fg: theme.color('descriptionForeground'), bg },
		);
	}
	return fit(row, width, bg);
}

export function noteRow(theme: Theme, width: number, text: string): Row {
	const bg = theme.color(BACKGROUND);
	return fit([{ text: ellipsize(` ${sanitize(text)}`, width), fg: theme.color('descriptionForeground'), bg }], width, bg);
}

export interface RecorderState {
	/** The recorded shortcut as written in `keybindings.json`. */
	readonly label: string;
	readonly warning: string | undefined;
	/** The names of commands that already have this shortcut. */
	readonly existing: readonly string[];
}

/** The line of the recording window with the shortcut field, and its offset. */
export const RECORDER_FIELD = { x: 3, y: 4 } as const;

export function recorder(theme: Theme, width: number, { label, warning, existing }: RecorderState): Row[] {
	const bg = theme.color('editorWidget.background'),
		fg = theme.color('editorWidget.foreground'),
		dim = theme.color('descriptionForeground', 'editorWidget.background'),
		innerWidth = width - 6;
	const line = (text: string, color = fg): Row => [{ text: `  ${ellipsize(sanitize(text), innerWidth)}`, fg: color, bg }];
	const field = theme.color('input.background', 'editorWidget.background');
	const count = existing.length,
		listed = existing.slice(0, MAX_LISTED_COMMANDS),
		others = count - listed.length;
	return box(theme, width, bg, [
		[],
		line('Press desired key combination and then press ENTER.'),
		[],
		[
			{ text: '  ', fg, bg },
			...fit([{ text: ellipsize(label, innerWidth), fg: theme.color('input.foreground'), bg: field }], innerWidth, field),
		],
		[],
		...(warning ? wrap(sanitize(warning), innerWidth).map(text => line(text, theme.color('editorWarning.foreground'))) : []),
		...(count ? [line(count === 1 ? '1 existing command has this keybinding' : `${count} existing commands have this keybinding`)] : []),
		...listed.map(name => line(`  ${name}`, dim)),
		...(others > 0 ? [line(`  and ${others} more`, dim)] : []),
		...(warning || count ? [[]] : []),
	]);
}

function cell(row: Row, width: number, bg: string): Row {
	if (width <= 0) {
		return [];
	}
	const textWidth = width - 2,
		isCut = row.reduce((sum, { text }) => sum + cellWidth(text), 0) > textWidth;
	const content = isCut ? [...fit(row, textWidth - 1, bg), { ...row[0]!, text: '…' }] : row;
	return fit([{ text: ' ', fg: bg, bg }, ...content], width, bg);
}

export const labelOf = (keybinding: IKeybindingItemEntry['keybindingItem']['keybinding'] | undefined): string =>
	keybinding?.getLabel() ?? '';

function sourceOf({ keybindingItem: { source } }: IKeybindingItemEntry): string {
	return typeof source === 'string' ? source : (source.displayName ?? source.name);
}
