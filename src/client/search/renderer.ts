import { lcut } from '../../upstream/textSearch.js';
import { fit, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import { Match, type FileResult, type ResultItem } from './searchResults.js';

const BACKGROUND = 'sideBar.background';
const EXPANDED = '⌄',
	COLLAPSED = '›';
const MATCH_INDENT = 4;
/** This part of the line shows the text before the match; without it the match would not be visible in a narrow bar. */
const CONTEXT_SHARE = 1 / 3;

export interface ResultRowState {
	readonly isFocused: boolean;
	/** The list has the focus, so the selected line stands out. */
	readonly hasListFocus: boolean;
	/** The path of the file's folder, relative to the open folder. */
	readonly directory: string;
	readonly showsReplacement: boolean;
}

export function resultRow(theme: Theme, width: number, item: ResultItem, state: ResultRowState): Row {
	const background = !state.isFocused ? BACKGROUND : state.hasListFocus ? 'list.focusBackground' : 'list.inactiveSelectionBackground';
	const bg = theme.color(background, BACKGROUND);
	const span = (text: string, fg: string, style: Partial<Span> = {}): Span => ({ text, fg, bg, ...style });
	const row = item instanceof Match ? matchRow(theme, width, item, state, span) : fileRow(theme, width, item, state, span);
	return fit(row, width, bg).map(part => ({ ...part, selected: state.isFocused }));
}

type SpanFactory = (text: string, fg: string, style?: Partial<Span>) => Span;

function fileRow(theme: Theme, width: number, file: FileResult, { directory }: ResultRowState, span: SpanFactory): Row {
	const fg = theme.color('sideBar.foreground'),
		{ path } = file.resource;
	const badge = ` ${file.count} `,
		textWidth = Math.max(0, width - cellWidth(badge) - 1);
	const name = ellipsize(` ${file.isExpanded ? EXPANDED : COLLAPSED} ${sanitize(path.slice(path.lastIndexOf('/') + 1))}`, textWidth),
		description = ellipsize(` ${sanitize(directory)}`, textWidth - cellWidth(name));
	return [
		...fit([span(name, fg), span(description, theme.color('descriptionForeground', BACKGROUND))], textWidth, span('', fg).bg),
		span(badge, theme.color('badge.foreground'), { bg: theme.color('badge.background', BACKGROUND) }),
	];
}

function matchRow(theme: Theme, width: number, match: Match, { showsReplacement }: ResultRowState, span: SpanFactory): Row {
	const fg = theme.color('sideBar.foreground'),
		{ before: start, inside, after } = match.excerpt;
	const before = lcut(start, Math.floor((width - MATCH_INDENT) * CONTEXT_SHARE), '…');
	const found = showsReplacement ? 'diffEditor.removedTextBackground' : 'editor.findMatchHighlightBackground';
	return [
		span(' '.repeat(MATCH_INDENT) + inline(before), fg),
		span(inline(inside), fg, { bg: theme.color(found, BACKGROUND), bold: !showsReplacement, strikethrough: showsReplacement }),
		...(showsReplacement
			? [span(inline(match.replaceString), fg, { bg: theme.color('diffEditor.insertedTextBackground', BACKGROUND), bold: true })]
			: []),
		span(inline(after), fg),
	];
}

/** In a single-line preview a tab is spacing, not a control character. */
const inline = (text: string): string => sanitize(text.replace(/\t/g, ' '));
