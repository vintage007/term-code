import type { Point } from '../terminal/mouse.js';
import type { Emulator } from './terminalInstance.js';

/** The default `terminal.integrated.wordSeparators` from VS Code. */
const WORD_SEPARATORS = new Set(' ()[]{}\',"`─‘’“”|');

/** A range of buffer cells numbered line by line, excluding `end`. */
export interface CellRange {
	readonly start: number;
	readonly end: number;
}

/**
 * Selecting with the mouse in the terminal. In xterm.js `SelectionService` does this, but only in the browser version. A single click
 * starts selecting characters, a double click words, and a triple click lines.
 */
export class TerminalSelection {
	/** The line from which ranges are counted. The emulator moves the marker when it removes the oldest lines. */
	private marker: ReturnType<Emulator['registerMarker']> | undefined;
	private anchor: CellRange | undefined;
	private head: CellRange | undefined;
	private unitAt: (cell: number) => CellRange = cell => this.characterAt(cell);

	constructor(private readonly emulator: Emulator) {}

	/** The selected cells; no value when nothing is selected. */
	get range(): CellRange | undefined {
		if (!this.anchor || !this.head || !this.marker || this.marker.isDisposed) {
			return undefined;
		}
		const base = this.marker.line * this.emulator.cols,
			start = Math.max(0, base + Math.min(this.anchor.start, this.head.start)),
			end = base + Math.max(this.anchor.end, this.head.end);
		return start < end ? { start, end } : undefined;
	}

	get text(): string {
		const { range } = this,
			{ cols, buffer } = this.emulator;
		if (!range) {
			return '';
		}
		let text = '';
		for (let y = Math.floor(range.start / cols); y * cols < range.end; y++) {
			const line = buffer.active.getLine(y);
			// A line wrapped at the edge of the terminal continues the previous one.
			text += y * cols > range.start && !line?.isWrapped ? '\n' : '';
			text += line?.translateToString(true, Math.max(0, range.start - y * cols), Math.min(cols, range.end - y * cols)) ?? '';
		}
		return text;
	}

	/** Starts at a place visible on the screen. A click alone only clears the previous selection. */
	start(point: Point, clicks: number): void {
		this.clear();
		const cell = this.cellAt(point);
		this.markLine(Math.floor(cell / this.emulator.cols));
		this.unitAt = clicks === 1 ? at => this.characterAt(at) : clicks === 2 ? at => this.wordAt(at) : at => this.lineAt(at);
		this.anchor = this.relative(this.unitAt(cell));
		this.head = clicks > 1 ? this.anchor : undefined;
	}

	/** Extends the selection to the given place. */
	extend(point: Point): void {
		if (this.anchor && this.marker && !this.marker.isDisposed) {
			this.head = this.relative(this.unitAt(this.cellAt(point)));
		}
	}

	selectAll(): void {
		const { cols, buffer } = this.emulator;
		let last = buffer.active.length - 1;
		while (last > 0 && !buffer.active.getLine(last)?.translateToString(true)) {
			last--;
		}
		this.clear();
		this.markLine(last);
		this.anchor = this.head = this.relative({ start: 0, end: (last + 1) * cols });
	}

	clear(): void {
		this.marker?.dispose();
		this.marker = this.anchor = this.head = undefined;
	}

	private markLine(line: number): void {
		const { baseY, cursorY } = this.emulator.buffer.active;
		this.marker = this.emulator.registerMarker(line - baseY - cursorY);
	}

	private relative({ start, end }: CellRange): CellRange {
		const base = this.marker!.line * this.emulator.cols;
		return { start: start - base, end: end - base };
	}

	private cellAt({ x, y }: Point): number {
		const { cols, rows, buffer } = this.emulator,
			clamp = (value: number, limit: number): number => Math.max(0, Math.min(limit - 1, value));
		return (buffer.active.viewportY + clamp(y, rows)) * cols + clamp(x, cols);
	}

	private widthAt(cell: number): number {
		const { cols, buffer } = this.emulator;
		return (
			buffer.active
				.getLine(Math.floor(cell / cols))
				?.getCell(cell % cols)
				?.getWidth() ?? 1
		);
	}

	/** A wide character takes two cells, and the second of them has zero width. */
	private characterAt(cell: number): CellRange {
		const start = this.widthAt(cell) === 0 ? cell - 1 : cell;
		return { start, end: start + Math.max(1, this.widthAt(start)) };
	}

	/** A word may be wrapped to the next line. On a separator only that character is selected. */
	private wordAt(cell: number): CellRange {
		const line = this.lineAt(cell);
		let { start, end } = this.characterAt(cell);
		if (this.isSeparator(start)) {
			return { start, end };
		}
		while (start > line.start && !this.isSeparator(start - 1)) {
			start--;
		}
		while (end < line.end && !this.isSeparator(end)) {
			end++;
		}
		return { start, end };
	}

	private isSeparator(cell: number): boolean {
		const { cols, buffer } = this.emulator,
			content = buffer.active.getLine(Math.floor(cell / cols))?.getCell(cell % cols);
		return content === undefined || (content.getWidth() > 0 && WORD_SEPARATORS.has(content.getChars() || ' '));
	}

	/** The whole line together with its wrapped continuation. */
	private lineAt(cell: number): CellRange {
		const { cols, buffer } = this.emulator;
		let first = Math.floor(cell / cols),
			last = first;
		while (first > 0 && buffer.active.getLine(first)?.isWrapped) {
			first--;
		}
		while (buffer.active.getLine(last + 1)?.isWrapped) {
			last++;
		}
		return { start: first * cols, end: (last + 1) * cols };
	}
}
