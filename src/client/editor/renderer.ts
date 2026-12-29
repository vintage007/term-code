import { EditorOption, Position, Range, TokenizationRegistry, type ViewModel } from '../../upstream/editor.js';
import type { Row, Span } from '../terminal/screen.js';
import { cellWidth, graphemes, sanitize } from '../terminal/text.js';
import { toHex, type Theme } from '../theme.js';
import type { TerminalCodeEditor } from './codeEditor.js';

const INDENT_GUIDE = '│';
const BRACKET_CLASS = /bracket-highlighting-(\d)/;
const BRACKET_COLORS = 6;

type Cell = { -readonly [K in keyof Span]: Span[K] };

export interface RenderedView {
	readonly rows: Row[];
	readonly cursor: { readonly x: number; readonly y: number } | undefined;
}

/** Wyróżnienia szukania według klasy CSS z VS Code, od najniższej warstwy. */
const FIND_LAYERS = [
	{ className: 'findScope', color: 'editor.findRangeHighlightBackground' },
	{ className: 'rangeHighlight', color: 'editor.rangeHighlightBackground' },
	{ className: 'findMatch', color: 'editor.findMatchHighlightBackground' },
	{ className: 'currentFindMatch', color: 'editor.findMatchBackground' },
] as const;

/** Rysuje widoczną część edytora: numery linii, kolorowanie, zaznaczenia, prowadnice wcięć i nawiasy. */
export function renderEditor(editor: TerminalCodeEditor, theme: Theme, focused: boolean): RenderedView {
	const { viewModel, background } = editor,
		{ width, height, contentLeft, contentWidth, lineNumbersWidth } = editor.getOption(EditorOption.layoutInfo);
	const top = Math.floor(viewModel.viewLayout.getCurrentScrollTop()),
		left = Math.floor(viewModel.viewLayout.getCurrentScrollLeft());
	const firstLine = top + 1,
		lastLine = Math.min(viewModel.getLineCount(), top + height);
	// Dzięki temu VS Code koloruje najpierw to, co widać.
	viewModel.setViewport(firstLine, lastLine, firstLine);
	viewModel.visibleLinesStabilized();

	const states = viewModel.getCursorStates().map(state => state.viewState),
		primary = states[0]!;
	const highlightLine = editor.getOption(EditorOption.renderLineHighlight) !== 'none' && states.every(state => state.selection.isEmpty());
	const paintFindMatches = findMatchPainter(editor, theme, new Range(firstLine, 1, lastLine, viewModel.getLineMaxColumn(lastLine)));
	const guides = viewModel.getLinesIndentGuides(firstLine, lastLine),
		activeGuide = viewModel.getActiveIndentGuide(primary.position.lineNumber, firstLine, lastLine);
	const { indentSize } = viewModel.model.getOptions();
	const rows: Row[] = [];
	for (let line = firstLine; line < firstLine + height; line++) {
		const isCurrent = line === primary.position.lineNumber;
		const bg = theme.color(isCurrent && highlightLine ? 'editor.lineHighlightBackground' : background, background);
		if (line > lastLine) {
			rows.push([{ text: ' '.repeat(width), fg: bg, bg }]);
			continue;
		}
		const cells = textCells(viewModel, line, left, contentWidth, bg, theme);
		const active = activeGuide.startLineNumber <= line && line <= activeGuide.endLineNumber ? activeGuide.indent : -1;
		for (let level = 0; level < guides[line - firstLine]!; level++) {
			const cell = cells[level * indentSize - left];
			if (cell?.text !== ' ') {
				continue;
			}
			cell.text = INDENT_GUIDE;
			cell.fg = theme.color(level + 1 === active ? 'editorIndentGuide.activeBackground1' : 'editorIndentGuide.background1');
		}
		for (const { selection } of states) {
			if (!selection.isEmpty() && selection.startLineNumber <= line && line <= selection.endLineNumber) {
				const from = line === selection.startLineNumber ? editor.cellOffset(line, selection.startColumn) : 0;
				// Zaznaczony koniec linii widać jako jedną dodatkową komórkę.
				const to =
					line === selection.endLineNumber
						? editor.cellOffset(line, selection.endColumn)
						: editor.cellOffset(line, viewModel.getLineMaxColumn(line)) + 1;
				const color = theme.color(focused ? 'editor.selectionBackground' : 'editor.inactiveSelectionBackground', background);
				paint(cells, from - left, to - left, color, true);
			}
		}
		paintFindMatches(cells, line, left);
		for (const { position } of states) {
			// Terminal ma jeden kursor, więc pozostałe rysujemy sami.
			const extra =
				position !== primary.position && position.lineNumber === line ? cells[editor.cellOffset(line, position.column) - left] : undefined;
			if (extra) {
				extra.fg = theme.color('editor.background');
				extra.bg = theme.color('editorCursor.foreground');
				extra.selected = true;
			}
		}
		rows.push([gutter(viewModel, line, isCurrent, lineNumbersWidth, contentLeft, bg, theme), ...join(cells)]);
	}

	const x = editor.cellOffset(primary.position.lineNumber, primary.position.column) - left,
		y = primary.position.lineNumber - firstLine;
	return { rows, cursor: focused && x >= 0 && x < contentWidth && y >= 0 && y < height ? { x: contentLeft + x, y } : undefined };
}

function paint(cells: Cell[], from: number, to: number, bg: string, isSelected: boolean): void {
	for (let x = Math.max(0, from); x < Math.min(cells.length, to); x++) {
		cells[x]!.bg = bg;
		cells[x]!.selected ||= isSelected;
	}
}

/** Jak w VS Code, znalezione fragmenty przykrywają zaznaczenie. */
function findMatchPainter(editor: TerminalCodeEditor, theme: Theme, viewport: Range): (cells: Cell[], line: number, left: number) => void {
	const decorations = editor.viewModel.getDecorationsInViewport(viewport);
	const layers = FIND_LAYERS.map(({ className, color }) => ({
		isCurrent: className === 'currentFindMatch',
		color,
		decorations: decorations.filter(({ options }) => options.className === className),
	})).filter(layer => layer.decorations.length);
	return (cells, line, left) => {
		for (const { isCurrent, color, decorations: layerDecorations } of layers) {
			for (const { range, options } of layerDecorations) {
				if (line < range.startLineNumber || line > range.endLineNumber) {
					continue;
				}
				const from = options.isWholeLine || line > range.startLineNumber ? 0 : editor.cellOffset(line, range.startColumn) - left;
				const to = options.isWholeLine || line < range.endLineNumber ? cells.length : editor.cellOffset(line, range.endColumn) - left;
				// Bez kolorów widać tylko bieżące trafienie: odwrócenie barw jest jedynym dostępnym wyróżnieniem.
				paint(cells, from, to, theme.color(color, editor.background), isCurrent);
			}
		}
	};
}

function gutter(
	viewModel: ViewModel,
	line: number,
	isCurrent: boolean,
	numberWidth: number,
	width: number,
	bg: string,
	theme: Theme,
): Span {
	const model = viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(line, 1));
	const text = numberWidth && model.column === 1 ? String(model.lineNumber) : '';
	return {
		text: text.padStart(numberWidth).padEnd(width),
		fg: theme.color(isCurrent ? 'editorLineNumber.activeForeground' : 'editorLineNumber.foreground'),
		bg,
	};
}

/** Zwraca dokładnie `width` komórek. Druga połowa szerokiego znaku ma pusty tekst. */
function textCells(viewModel: ViewModel, line: number, left: number, width: number, bg: string, theme: Theme): Cell[] {
	const { content, tokens, inlineDecorations, tabSize } = viewModel.getViewLineRenderingData(line);
	const colorMap = TokenizationRegistry.getColorMap(),
		foreground = theme.color('editor.foreground');
	const brackets = inlineDecorations.flatMap(({ range, inlineClassName }) => {
		const level = BRACKET_CLASS.exec(inlineClassName)?.[1];
		return level === undefined
			? []
			: [
					{
						start: range.startColumn - 1,
						end: range.endColumn - 1,
						fg: theme.color(`editorBracketHighlight.foreground${(Number(level) % BRACKET_COLORS) + 1}`),
					},
				];
	});
	const cells: Cell[] = [];
	const push = (x: number, text: string, cellCount: number, style: Omit<Cell, 'text' | 'bg'>): void => {
		// Szeroki znak przecięty krawędzią zastępują spacje.
		const whole = x >= left && x + cellCount <= left + width;
		for (let i = 0; i < cellCount; i++) {
			if (x + i >= left && x + i < left + width) {
				cells.push({ ...style, bg, text: !whole ? ' ' : i === 0 ? text : '' });
			}
		}
	};
	let x = 0,
		offset = 0;
	for (let token = 0; token < tokens.getCount() && x < left + width; token++) {
		const end = tokens.getEndOffset(token),
			{ italic, bold, underline } = tokens.getPresentation(token),
			color = colorMap?.[tokens.getForeground(token)];
		const style = { fg: color ? toHex(color) : foreground, italic, bold, underline };
		for (const { text, width: cellCount } of graphemes(content.slice(offset, end))) {
			if (x >= left + width) {
				break;
			}
			const bracket = brackets.find(({ start, end: bracketEnd }) => start <= offset && offset < bracketEnd);
			if (text === '\t') {
				const spaces = tabSize - (x % tabSize);
				for (let i = 0; i < spaces; i++) {
					push(x++, ' ', 1, style);
				}
			} else if (cellCount) {
				push(x, sanitize(text), cellCount, bracket ? { ...style, fg: bracket.fg } : style);
				x += cellCount;
			}
			offset += text.length;
		}
		offset = end;
	}
	while (cells.length < width) {
		cells.push({ text: ' ', fg: foreground, bg });
	}
	return cells;
}

/** Szerokość tekstu z tabulatorami, licząc od początku linii. */
export function measure(text: string, tabSize: number): number {
	let x = 0;
	text.split('\t').forEach((part, i) => {
		if (i > 0) {
			x += tabSize - (x % tabSize);
		}
		x += cellWidth(sanitize(part));
	});
	return x;
}

/** Odwrotność `measure`: kolumna w miejscu komórki `cell`. Dalsza połowa szerokiego znaku należy już do następnej. */
export function columnAt(text: string, cell: number, tabSize: number): number {
	let x = 0,
		offset = 0;
	for (const { text: part, width } of graphemes(text)) {
		const cells = part === '\t' ? tabSize - (x % tabSize) : width;
		if (cell - x < cells / 2) {
			break;
		}
		x += cells;
		offset += part.length;
	}
	return offset + 1;
}

function join(cells: readonly Cell[]): Span[] {
	const spans: Cell[] = [];
	for (const cell of cells) {
		const last = spans.at(-1);
		if (
			last &&
			last.fg === cell.fg &&
			last.bg === cell.bg &&
			last.italic === cell.italic &&
			last.bold === cell.bold &&
			last.underline === cell.underline &&
			last.selected === cell.selected
		) {
			last.text += cell.text;
		} else {
			spans.push({ ...cell });
		}
	}
	return spans;
}
