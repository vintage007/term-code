import { colorCode, readableOn, type ColorMode } from './color.js';
import type { MouseHit, MouseTarget, Point } from './mouse.js';
import { cellWidth, graphemes, truncate } from './text.js';

export interface Span {
	readonly text: string;
	readonly fg: string;
	readonly bg: string;
	readonly bold?: boolean;
	readonly dim?: boolean;
	readonly italic?: boolean;
	readonly underline?: boolean;
	readonly strikethrough?: boolean;
	/** Zaznaczenie: w terminalu bez kolorów pokazuje je odwrócenie barw. */
	readonly selected?: boolean;
	/** Reaguje na mysz w miejscu tego tekstu. */
	readonly target?: MouseTarget;
}
export type Row = readonly Span[];

const BOLD = 1,
	ITALIC = 2,
	UNDERLINE = 4,
	REVERSE = 8,
	STRIKETHROUGH = 16,
	DIM = 32;
const ATTRIBUTE_CODES = [
	[BOLD, '1'],
	[DIM, '2'],
	[ITALIC, '3'],
	[UNDERLINE, '4'],
	[REVERSE, '7'],
	[STRIKETHROUGH, '9'],
] as const;
const CONTINUATION = '';
const BEGIN_FRAME = '\x1b[?2026h\x1b[?25l',
	END_FRAME = '\x1b[?2026l',
	SHOW_CURSOR = '\x1b[?25h';

interface Cell {
	readonly text: string;
	readonly fg: string;
	readonly bg: string;
	readonly attributes: number;
	readonly target: MouseTarget | undefined;
}

const same = (a: Cell | undefined, b: Cell): boolean =>
	a !== undefined && a.text === b.text && a.fg === b.fg && a.bg === b.bg && a.attributes === b.attributes;
const isSimple = (text: string): boolean => text.length === 1 && text < '\u0300';

/** Siatka komórek. Porównuje nową klatkę z poprzednią i wysyła tylko różnice. */
export class Screen {
	private previous: Cell[][] = [];
	private next: Cell[][] = [];
	/** Lewe górne rogi miejsc reagujących na mysz w poprzedniej i w nowej klatce. */
	private origins = new Map<MouseTarget, Point>();
	private nextOrigins = new Map<MouseTarget, Point>();

	constructor(
		private readonly mode: ColorMode,
		private columns: number,
		private rows: number,
	) {}

	/** Po zmianie rozmiaru zawartość ekranu jest nieznana, więc następna klatka rysuje wszystko. */
	resize(columns: number, rows: number): void {
		this.columns = columns;
		this.rows = rows;
		this.previous = [];
		this.next = [];
	}

	put(x: number, y: number, row: Row): void {
		if (y < 0 || y >= this.rows) {
			return;
		}
		const line = (this.next[y] ??= []);
		for (const span of row) {
			const { target } = span;
			if (target && !this.nextOrigins.has(target)) {
				this.nextOrigins.set(target, { x, y });
			}
			const attributes =
				(span.bold ? BOLD : 0) |
				(span.dim ? DIM : 0) |
				(span.italic ? ITALIC : 0) |
				(span.underline ? UNDERLINE : 0) |
				(span.strikethrough ? STRIKETHROUGH : 0) |
				(this.mode === 'none' && span.selected ? REVERSE : 0);
			// Motyw dobiera kolory tekstu do zwykłego tła, a na zaznaczeniu mogłyby się z nim zlać.
			const fg = span.selected ? readableOn(span.bg, span.fg) : span.fg;
			for (const { text, width } of graphemes(span.text)) {
				if (width === 0 || x + width > this.columns) {
					continue;
				}
				this.breakWideCell(line, x);
				// Kolor tekstu spacji jest niewidoczny; pominięcie go zmniejsza liczbę różnic.
				line[x++] = { text, fg: text === ' ' ? '' : fg, bg: span.bg, attributes, target };
				if (width === 2) {
					line[x++] = { text: CONTINUATION, fg, bg: span.bg, attributes, target };
				}
			}
		}
	}

	/** Nakładka może zakryć tylko drugą połowę szerokiego znaku; pierwsza musi wtedy zniknąć. */
	private breakWideCell(line: Cell[], x: number): void {
		const covered = line[x];
		if (covered?.text === CONTINUATION && line[x - 1]) {
			line[x - 1] = { ...line[x - 1]!, text: ' ' };
		}
		const after = line[x + 1];
		if (covered && covered.text !== CONTINUATION && after?.text === CONTINUATION) {
			line[x + 1] = { ...after, text: ' ' };
		}
	}

	/** Miejsce reagujące na mysz w klatce, którą widzi użytkownik. */
	targetAt({ x, y }: Point): MouseHit | undefined {
		const target = this.previous[y]?.[x]?.target;
		return target && { target, origin: this.origins.get(target)! };
	}

	/** Zwraca dane do wysłania i zapamiętuje klatkę. Bez kursora ekran nie ma miejsca wprowadzania tekstu. */
	flush(cursor: { readonly x: number; readonly y: number } | undefined): string {
		let out = `${BEGIN_FRAME}\x1b[0m`,
			fg = '',
			bg = '',
			attributes = 0,
			atX = -1,
			atY = -1;
		this.next.forEach((line, y) =>
			line.forEach((cell, x) => {
				if (cell.text === CONTINUATION || same(this.previous[y]?.[x], cell)) {
					return;
				}
				if (atY !== y || atX !== x) {
					out += `\x1b[${y + 1};${x + 1}H`;
				}
				const codes: string[] = [];
				if (cell.attributes !== attributes) {
					codes.push('0');
					fg = bg = '';
					attributes = cell.attributes;
					for (const [bit, code] of ATTRIBUTE_CODES) {
						if (attributes & bit) {
							codes.push(code);
						}
					}
				}
				if (cell.fg && cell.fg !== fg) {
					codes.push(colorCode(cell.fg, 'fg', this.mode));
					fg = cell.fg;
				}
				if (cell.bg !== bg) {
					codes.push(colorCode(cell.bg, 'bg', this.mode));
					bg = cell.bg;
				}
				const style = codes.filter(Boolean).join(';');
				if (style) {
					out += `\x1b[${style}m`;
				}
				out += cell.text;
				// Terminale różnie liczą szerokość emoji i znaków łączonych, więc po nich ustawiamy kursor jawnie.
				atX = isSimple(cell.text) ? x + 1 : -1;
				atY = y;
			}),
		);
		this.previous = this.next;
		this.next = [];
		this.origins = this.nextOrigins;
		this.nextOrigins = new Map();
		return `${out}\x1b[0m${cursor ? `\x1b[${cursor.y + 1};${cursor.x + 1}H${SHOW_CURSOR}` : ''}${END_FRAME}`;
	}
}

export const rowWidth = (row: Row): number => row.reduce((sum, { text }) => sum + cellWidth(text), 0);

/** Cały wiersz reaguje na mysz, oprócz części, które mają już własne miejsce, np. przycisków. */
export const withTarget = (row: Row, target: MouseTarget): Row => row.map(span => (span.target ? span : { ...span, target }));

/** Przycina lub dopełnia wiersz do dokładnie `width` komórek. */
export function fit(row: Row, width: number, bg: string): Row {
	const out: Span[] = [];
	let used = 0;
	for (const span of row) {
		const text = truncate(span.text, width - used);
		if (text) {
			out.push({ ...span, text });
			used += cellWidth(text);
		}
		if (text !== span.text) {
			break;
		}
	}
	if (used < width) {
		out.push({ text: ' '.repeat(width - used), fg: bg, bg });
	}
	return out;
}
