import { EditorOption, Position, Range, RenderLineNumbersType, TokenizationRegistry, type ViewModel } from '../../upstream/editor.js';
import type { Row, Span } from '../terminal/screen.js';
import { cellWidth, graphemes, sanitize } from '../terminal/text.js';
import { toHex, type Theme } from '../theme.js';
import type { TerminalCodeEditor } from './codeEditor.js';

const INDENT_GUIDE = '│';
/** Tyle co w VS Code przy `"editor.lineNumbers": "interval"`. */
const LINE_NUMBER_INTERVAL = 10;
const BRACKET_CLASS = /bracket-highlighting-(\d)/;
const BRACKET_COLORS = 6;
/** Zastępuje każdą komórkę hasła. */
const PASSWORD_CHARACTER = '•';

type Cell = { -readonly [K in keyof Span]: Span[K] };

export interface RenderedView {
	readonly rows: Row[];
	readonly cursor: { readonly x: number; readonly y: number } | undefined;
}

/** Wyróżnienia porównania plików według klasy CSS z VS Code: całe wiersze, a na nich zmienione fragmenty. */
const DIFF_LAYERS = [
	{ className: 'line-insert', color: 'diffEditor.insertedLineBackground' },
	{ className: 'line-delete', color: 'diffEditor.removedLineBackground' },
	{ className: 'char-insert', color: 'diffEditor.insertedTextBackground' },
	{ className: 'char-delete', color: 'diffEditor.removedTextBackground' },
] as const;
/** Znak przy numerze zmienionego wiersza. Widać go także w terminalu bez kolorów. */
const DIFF_SIGNS = [
	{ className: 'line-insert', sign: '+' },
	{ className: 'line-delete', sign: '-' },
] as const;
/** Wypełnia miejsce, w którym druga strona porównania ma wiersze, a ta nie. */
const GAP = '╱';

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
	const {
		startLineNumber: firstLine,
		endLineNumber: lastLine,
		relativeVerticalOffset,
		bigNumbersDelta,
	} = viewModel.viewLayout.getLinesViewportData();
	// Dzięki temu VS Code koloruje najpierw to, co widać.
	viewModel.setViewport(firstLine, lastLine, firstLine);
	viewModel.visibleLinesStabilized();

	const states = viewModel.getCursorStates().map(state => state.viewState),
		primary = states[0]!;
	const highlightLine = editor.getOption(EditorOption.renderLineHighlight) !== 'none' && states.every(state => state.selection.isEmpty());
	const decorations = viewModel.getDecorationsInViewport(new Range(firstLine, 1, lastLine, viewModel.getLineMaxColumn(lastLine))),
		paintDifferences = decorationPainter(editor, theme, decorations, DIFF_LAYERS),
		paintFindMatches = decorationPainter(editor, theme, decorations, FIND_LAYERS);
	const guides = viewModel.getLinesIndentGuides(firstLine, lastLine),
		activeGuide = viewModel.getActiveIndentGuide(primary.position.lineNumber, firstLine, lastLine);
	const { indentSize } = viewModel.model.getOptions();
	const contentHeight = viewModel.viewLayout.getVerticalOffsetAfterLineNumber(viewModel.getLineCount(), true);
	const rows = Array.from({ length: height }, (_, y): Row => {
		const isGap = top + y < contentHeight;
		return [
			{ text: (isGap ? GAP : ' ').repeat(width), fg: theme.color('diffEditor.diagonalFill', background), bg: theme.color(background) },
		];
	});
	for (let line = firstLine; line <= lastLine; line++) {
		const y = relativeVerticalOffset[line - firstLine]! + bigNumbersDelta - top;
		if (y < 0 || y >= height) {
			continue;
		}
		const isCurrent = line === primary.position.lineNumber;
		const bg = theme.color(isCurrent && highlightLine ? 'editor.lineHighlightBackground' : background, background);
		const cells = textCells(editor, line, left, contentWidth, bg, theme);
		const active = activeGuide.startLineNumber <= line && line <= activeGuide.endLineNumber ? activeGuide.indent : -1;
		for (let level = 0; level < guides[line - firstLine]!; level++) {
			const cell = cells[level * indentSize - left];
			if (cell?.text !== ' ') {
				continue;
			}
			cell.text = INDENT_GUIDE;
			cell.fg = theme.color(level + 1 === active ? 'editorIndentGuide.activeBackground1' : 'editorIndentGuide.background1');
		}
		paintDifferences(cells, line, left);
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
		const sign = DIFF_SIGNS.find(({ className }) =>
			decorations.some(
				({ range, options }) => options.className === className && range.startLineNumber <= line && line <= range.endLineNumber,
			),
		)?.sign;
		rows[y] = [gutter(editor, line, isCurrent, lineNumbersWidth, contentLeft, sign, bg, theme), ...join(cells)];
	}

	const x = editor.cellOffset(primary.position.lineNumber, primary.position.column) - left,
		y = viewModel.viewLayout.getVerticalOffsetForLineNumber(primary.position.lineNumber) - top;
	return { rows, cursor: focused && x >= 0 && x < contentWidth && y >= 0 && y < height ? { x: contentLeft + x, y } : undefined };
}

function paint(cells: Cell[], from: number, to: number, bg: string, isSelected: boolean): void {
	for (let x = Math.max(0, from); x < Math.min(cells.length, to); x++) {
		cells[x]!.bg = bg;
		cells[x]!.selected ||= isSelected;
	}
}

/** Jak w VS Code, znalezione fragmenty przykrywają zaznaczenie, a ono różnice między plikami. */
function decorationPainter(
	editor: TerminalCodeEditor,
	theme: Theme,
	decorations: ReturnType<ViewModel['getDecorationsInViewport']>,
	styles: readonly { readonly className: string; readonly color: string }[],
): (cells: Cell[], line: number, left: number) => void {
	const layers = styles
		.map(({ className, color }) => ({
			isCurrent: className === 'currentFindMatch',
			color,
			decorations: decorations.filter(({ options }) => options.className === className),
		}))
		.filter(layer => layer.decorations.length);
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

/** Numer w trybie z `editor.lineNumbers`: zwykły, odległość od kursora albo tylko co dziesiąty. */
function lineNumber(editor: TerminalCodeEditor, line: number): string {
	const { renderType } = editor.getOption(EditorOption.lineNumbers),
		current = editor.getPosition().lineNumber;
	if (renderType === RenderLineNumbersType.Relative) {
		return String(line === current ? line : Math.abs(line - current));
	}
	const isShown =
		renderType !== RenderLineNumbersType.Interval ||
		line === current ||
		line % LINE_NUMBER_INTERVAL === 0 ||
		line === editor.model.getLineCount();
	return isShown ? String(line) : '';
}

function gutter(
	editor: TerminalCodeEditor,
	line: number,
	isCurrent: boolean,
	numberWidth: number,
	width: number,
	sign: string | undefined,
	bg: string,
	theme: Theme,
): Span {
	const position = editor.viewModel.coordinatesConverter.convertViewPositionToModelPosition(new Position(line, 1));
	const text = numberWidth && position.column === 1 ? lineNumber(editor, position.lineNumber) : '';
	return {
		text: `${text.padStart(numberWidth)}${sign ?? ''}`.padEnd(width),
		fg: theme.color(isCurrent ? 'editorLineNumber.activeForeground' : 'editorLineNumber.foreground'),
		bg,
	};
}

/** Zwraca dokładnie `width` komórek. Druga połowa szerokiego znaku ma pusty tekst. */
function textCells(
	{ viewModel, isPassword }: TerminalCodeEditor,
	line: number,
	left: number,
	width: number,
	bg: string,
	theme: Theme,
): Cell[] {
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
					push(x++, isPassword ? PASSWORD_CHARACTER : ' ', 1, style);
				}
			} else if (isPassword) {
				for (let i = 0; i < cellCount; i++) {
					push(x++, PASSWORD_CHARACTER, 1, style);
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
