import type { Point } from '../terminal/mouse.js';
import type { Emulator } from './terminalInstance.js';

/** Domyślne `terminal.integrated.wordSeparators` z VS Code. */
const WORD_SEPARATORS = new Set(' ()[]{}\',"`─‘’“”|');

/** Zakres komórek bufora ponumerowanych wiersz po wierszu, bez `end`. */
export interface CellRange {
	readonly start: number;
	readonly end: number;
}

/**
 * Zaznaczenie myszą w terminalu. W xterm.js robi to `SelectionService`, ale jest tylko w wersji dla przeglądarki.
 * Pojedyncze kliknięcie zaczyna zaznaczanie znaków, podwójne słów, a potrójne wierszy.
 */
export class TerminalSelection {
	/** Wiersz, od którego liczone są zakresy. Emulator przesuwa znacznik, gdy usuwa najstarsze wiersze. */
	private marker: ReturnType<Emulator['registerMarker']> | undefined;
	private anchor: CellRange | undefined;
	private head: CellRange | undefined;
	private unitAt: (cell: number) => CellRange = cell => this.characterAt(cell);

	constructor(private readonly emulator: Emulator) {}

	/** Zaznaczone komórki; bez wartości, gdy nic nie jest zaznaczone. */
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
			// Wiersz zawinięty na krawędzi terminala jest dalszym ciągiem poprzedniego.
			text += y * cols > range.start && !line?.isWrapped ? '\n' : '';
			text += line?.translateToString(true, Math.max(0, range.start - y * cols), Math.min(cols, range.end - y * cols)) ?? '';
		}
		return text;
	}

	/** Zaczyna w miejscu widocznym na ekranie. Samo kliknięcie tylko usuwa poprzednie zaznaczenie. */
	start(point: Point, clicks: number): void {
		this.clear();
		const cell = this.cellAt(point);
		this.markLine(Math.floor(cell / this.emulator.cols));
		this.unitAt = clicks === 1 ? at => this.characterAt(at) : clicks === 2 ? at => this.wordAt(at) : at => this.lineAt(at);
		this.anchor = this.relative(this.unitAt(cell));
		this.head = clicks > 1 ? this.anchor : undefined;
	}

	/** Rozciąga zaznaczenie do podanego miejsca. */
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

	/** Szeroki znak zajmuje dwie komórki, a druga z nich ma szerokość zero. */
	private characterAt(cell: number): CellRange {
		const start = this.widthAt(cell) === 0 ? cell - 1 : cell;
		return { start, end: start + Math.max(1, this.widthAt(start)) };
	}

	/** Słowo może być zawinięte do następnego wiersza. Na separatorze zaznacza tylko ten znak. */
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

	/** Cały wiersz razem z zawiniętym dalszym ciągiem. */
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
