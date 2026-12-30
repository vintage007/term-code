import type { Row, Span } from '../terminal/screen.js';
import { cellWidth, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import type { Emulator } from './terminalInstance.js';
import type { CellRange } from './terminalSelection.js';

const BACKGROUND = 'terminal.background',
	FOREGROUND = 'terminal.foreground';
/** Names from VS Code themes in the order of the terminal palette. */
const ANSI_COLORS = ['Black', 'Red', 'Green', 'Yellow', 'Blue', 'Magenta', 'Cyan', 'White'];
const CUBE_START = 16,
	GRAY_START = 232;
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];
const BRIGHT = 8;

type BufferCell = NonNullable<ReturnType<NonNullable<ReturnType<Emulator['buffer']['active']['getLine']>>['getCell']>>;

const toHex = (...channels: readonly number[]): string => `#${channels.map(value => value.toString(16).padStart(2, '0')).join('')}`;

function paletteColor(theme: Theme, index: number): string {
	if (index < CUBE_START) {
		return theme.color(`terminal.ansi${index < BRIGHT ? '' : 'Bright'}${ANSI_COLORS[index % BRIGHT]!}`);
	}
	if (index >= GRAY_START) {
		const level = 8 + (index - GRAY_START) * 10;
		return toHex(level, level, level);
	}
	const cube = index - CUBE_START;
	return toHex(CUBE_LEVELS[Math.floor(cube / 36)]!, CUBE_LEVELS[Math.floor(cube / 6) % 6]!, CUBE_LEVELS[cube % 6]!);
}

const rgbColor = (value: number): string => toHex((value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff);

function cellSpan(theme: Theme, cell: BufferCell): Span {
	const isBold = cell.isBold() !== 0;
	let fg = theme.color(FOREGROUND),
		bg = theme.color(BACKGROUND);
	if (cell.isFgPalette()) {
		const index = cell.getFgColor();
		// As in VS Code: bold text in a basic color is brighter.
		fg = paletteColor(theme, isBold && index < BRIGHT ? index + BRIGHT : index);
	} else if (cell.isFgRGB()) {
		fg = rgbColor(cell.getFgColor());
	}
	if (cell.isBgPalette()) {
		bg = paletteColor(theme, cell.getBgColor());
	} else if (cell.isBgRGB()) {
		bg = rgbColor(cell.getBgColor());
	}
	const isInverse = cell.isInverse() !== 0;
	return {
		text: cell.isInvisible() ? ' '.repeat(cell.getWidth()) : fitCell(cell.getChars(), cell.getWidth()),
		fg: isInverse ? bg : fg,
		bg: isInverse ? fg : bg,
		bold: isBold,
		dim: cell.isDim() !== 0,
		italic: cell.isItalic() !== 0,
		underline: cell.isUnderline() !== 0,
		strikethrough: cell.isStrikethrough() !== 0,
		selected: isInverse,
	};
}

/** The emulator and our grid may count the width of emoji differently. The emulator wins, because the program writes according to it. */
function fitCell(chars: string, width: number): string {
	const text = sanitize(chars) || ' ',
		own = cellWidth(text);
	return own === width ? text : own < width ? text + ' '.repeat(width - own) : '□'.padEnd(width);
}

/** The visible part of the buffer, exactly as many lines and cells as the emulator has. */
export function renderTerminal(theme: Theme, emulator: Emulator, selection: CellRange | undefined): Row[] {
	const { active } = emulator.buffer,
		selected = { bg: theme.color('terminal.selectionBackground', BACKGROUND), selected: true };
	return Array.from({ length: emulator.rows }, (_, y) => {
		const line = active.getLine(active.viewportY + y),
			firstCell = (active.viewportY + y) * emulator.cols,
			row: Span[] = [];
		for (let x = 0; x < emulator.cols; x++) {
			const cell = line?.getCell(x),
				isSelected = selection !== undefined && selection.start <= firstCell + x && firstCell + x < selection.end;
			if (!cell || cell.getWidth()) {
				const span = cell ? cellSpan(theme, cell) : { text: ' ', fg: theme.color(FOREGROUND), bg: theme.color(BACKGROUND) };
				row.push(isSelected ? { ...span, ...selected } : span);
			}
		}
		return row;
	});
}

/** The program's cursor, unless the program hid it or the view is scrolled. */
export function terminalCursor({ buffer: { active }, modes, cols }: Emulator): { x: number; y: number } | undefined {
	return modes.showCursor && active.viewportY === active.baseY ? { x: Math.min(active.cursorX, cols - 1), y: active.cursorY } : undefined;
}
