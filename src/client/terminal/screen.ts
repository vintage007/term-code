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
	/** A selection: in a terminal without colors, inverted colors show it. */
	readonly selected?: boolean;
	/** Reacts to the mouse at the place of this text. */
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

/** A cell grid. Compares the new frame with the previous one and sends only the differences. */
export class Screen {
	private previous: Cell[][] = [];
	private next: Cell[][] = [];
	/** The top left corners of places that react to the mouse in the previous and the new frame. */
	private origins = new Map<MouseTarget, Point>();
	private nextOrigins = new Map<MouseTarget, Point>();

	constructor(
		private readonly mode: ColorMode,
		private columns: number,
		private rows: number,
	) {}

	/** After a resize the screen content is unknown, so the next frame draws everything. */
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
			// The theme matches text colors to the ordinary background, and on a selection they could blend into it.
			const fg = span.selected ? readableOn(span.bg, span.fg) : span.fg;
			for (const { text, width } of graphemes(span.text)) {
				if (width === 0 || x + width > this.columns) {
					continue;
				}
				this.breakWideCell(line, x);
				// The text color of a space is invisible; leaving it out reduces the number of differences.
				line[x++] = { text, fg: text === ' ' ? '' : fg, bg: span.bg, attributes, target };
				if (width === 2) {
					line[x++] = { text: CONTINUATION, fg, bg: span.bg, attributes, target };
				}
			}
		}
	}

	/** An overlay may cover only the second half of a wide character; the first one must then disappear. */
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

	/** The place that reacts to the mouse in the frame that the user sees. */
	targetAt({ x, y }: Point): MouseHit | undefined {
		const target = this.previous[y]?.[x]?.target;
		return target && { target, origin: this.origins.get(target)! };
	}

	/** Returns the data to send and remembers the frame. Without a cursor the screen has no place for typing text. */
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
				// Terminals count the width of emoji and combining characters differently, so after them we set the cursor explicitly.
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

/** The whole line reacts to the mouse, except for parts that already have their own place, e.g. buttons. */
export const withTarget = (row: Row, target: MouseTarget): Row => row.map(span => (span.target ? span : { ...span, target }));

/** Trims or pads a line to exactly `width` cells. */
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
