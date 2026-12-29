import * as fs from 'node:fs';
import * as path from 'node:path';
import { Range } from 'vs/editor/common/core/range.js';
import type { TextModel } from 'vs/editor/common/model/textModel.js';
import { Highlighter } from './highlight.js';
import { createModel } from './model.js';
import { cellWidth, graphemes, sanitize } from './text.js';
import { loadTheme, type Theme } from './theme.js';

export interface Span { readonly text: string; readonly fg: string; readonly bg: string; readonly bold?: boolean; readonly italic?: boolean; readonly underline?: boolean }
export type Row = Span[];
export type Command = 'up' | 'down' | 'left' | 'right' | 'pageUp' | 'pageDown' | 'enter' | 'backspace' | 'toggleSidebar' | 'nextTab' | 'quit';

/** Gotowe do narysowania części ekranu. Każdy wiersz ma dokładnie szerokość swojej części. */
export interface View {
	readonly activityBar: Row[]; readonly sideBar: Row[]; readonly tabs: Row; readonly breadcrumb: Row;
	readonly editor: Row[]; readonly statusBar: Row; readonly cursor: { readonly x: number; readonly y: number };
}

const ACTIVITY_WIDTH = 4, SIDE_WIDTH = 30, GUTTER_WIDTH = 7, TAB_SIZE = 4;
const HEADER_ROWS = 2, STATUS_ROWS = 1;

interface Document { readonly name: string; readonly model: TextModel; readonly highlighter: Highlighter; line: number; column: number; top: number; dirty: boolean }

export class App {
	private active = 0;
	private sideBarVisible = true;
	private cols = 80;
	private rows = 24;

	private constructor(private readonly folder: string, private readonly files: string[], private readonly documents: Document[], private readonly theme: Theme) { }

	static async open(paths: string[]): Promise<App> {
		const assets = path.join(import.meta.dirname, 'assets');
		const theme = loadTheme(path.join(assets, 'themes/2026-dark.json'));
		const documents = await Promise.all(paths.map(async file => {
			const model = createModel(fs.readFileSync(file, 'utf8'));
			const highlighter = await Highlighter.create(path.join(assets, 'TypeScript.tmLanguage.json'), path.join(assets, 'onig.wasm'), theme, n => model.getLineContent(n));
			return { name: path.basename(file), model, highlighter, line: 1, column: 1, top: 1, dirty: false };
		}));
		const folder = path.dirname(paths[0]!);
		const files = fs.readdirSync(folder, { withFileTypes: true })
			.sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
			.map(e => (e.isDirectory() ? '› ' : '  ') + e.name);
		return new App(folder, files, documents, theme);
	}

	resize(cols: number, rows: number): void { this.cols = cols; this.rows = rows; this.reveal(); }

	private get doc(): Document { return this.documents[this.active]!; }
	private get editorRows(): number { return this.rows - HEADER_ROWS - STATUS_ROWS; }

	run(command: Command): void {
		const doc = this.doc;
		switch (command) {
			case 'up': this.moveTo(doc.line - 1, doc.column); break;
			case 'down': this.moveTo(doc.line + 1, doc.column); break;
			case 'left': this.moveTo(doc.line, doc.column - 1); break;
			case 'right': this.moveTo(doc.line, doc.column + 1); break;
			case 'pageUp': doc.top -= this.editorRows; this.moveTo(doc.line - this.editorRows, doc.column); break;
			case 'pageDown': doc.top += this.editorRows; this.moveTo(doc.line + this.editorRows, doc.column); break;
			case 'enter': this.type('\n'); break;
			case 'backspace': this.backspace(); break;
			case 'toggleSidebar': this.sideBarVisible = !this.sideBarVisible; break;
			case 'nextTab': this.active = (this.active + 1) % this.documents.length; this.reveal(); break;
			case 'quit': break;
		}
	}

	type(text: string): void {
		const { line, column, model } = this.doc;
		this.edit(new Range(line, column, line, column), text);
		const end = model.getPositionAt(model.getOffsetAt({ lineNumber: line, column }) + text.length);
		this.moveTo(end.lineNumber, end.column);
	}

	private backspace(): void {
		const { line, column, model } = this.doc;
		const offset = model.getOffsetAt({ lineNumber: line, column });
		if (offset === 0) { return; }
		const start = model.getPositionAt(offset - 1);
		this.edit(new Range(start.lineNumber, start.column, line, column), '');
		this.moveTo(start.lineNumber, start.column);
	}

	private edit(range: Range, text: string): void {
		this.doc.model.pushEditOperations(null, [{ range, text }], () => null);
		this.doc.highlighter.invalidateFrom(range.startLineNumber);
		this.doc.dirty = true;
	}

	private moveTo(line: number, column: number): void {
		const position = this.doc.model.validatePosition({ lineNumber: line, column });
		this.doc.line = position.lineNumber;
		this.doc.column = position.column;
		this.reveal();
	}

	private reveal(): void {
		const doc = this.doc;
		const last = Math.max(1, doc.model.getLineCount() - this.editorRows + 1);
		doc.top = Math.min(Math.max(doc.top, doc.line - this.editorRows + 1), doc.line, Math.max(last, doc.line - this.editorRows + 1));
		doc.top = Math.max(1, doc.top);
	}

	view(): View {
		const bodyRows = this.rows - STATUS_ROWS;
		const side = this.sideBarVisible ? SIDE_WIDTH : 0;
		const width = this.cols - ACTIVITY_WIDTH - side;
		const left = this.doc.model.getLineContent(this.doc.line).slice(0, this.doc.column - 1);
		return {
			activityBar: this.activityBar(bodyRows), sideBar: this.sideBarVisible ? this.sideBar(bodyRows) : [],
			tabs: this.tabs(width), breadcrumb: this.breadcrumb(width),
			editor: Array.from({ length: this.editorRows }, (_, i) => this.editorLine(this.doc.top + i, width)),
			statusBar: this.statusBar(),
			cursor: { x: Math.min(this.cols - 1, ACTIVITY_WIDTH + side + GUTTER_WIDTH + displayWidth(left)), y: HEADER_ROWS + this.doc.line - this.doc.top },
		};
	}

	private activityBar(rows: number): Row[] {
		const bg = this.theme.color('activityBar.background'), active = this.theme.color('activityBar.foreground'), inactive = this.theme.color('activityBar.inactiveForeground');
		const icons = new Map([[0, '≡'], [2, '⌕'], [4, '⑂'], [rows - 1, '⚙']]);
		return Array.from({ length: rows }, (_, y) => {
			const selected = y === 0 && this.sideBarVisible;
			return [{ text: selected ? '▎' : ' ', fg: active, bg }, ...pad([{ text: icons.get(y) ?? '', fg: selected ? active : inactive, bg }], ACTIVITY_WIDTH - 1, bg)];
		});
	}

	private sideBar(rows: number): Row[] {
		const bg = this.theme.color('sideBar.background'), fg = this.theme.color('sideBar.foreground'), border = this.theme.color('sideBar.border');
		const line = (text: string, background = bg, bold = false): Row => [...pad([{ text: ' ' + sanitize(text), fg, bg: background, bold }], SIDE_WIDTH - 1, background), { text: '│', fg: border, bg }];
		const selected = this.theme.color('list.activeSelectionBackground', 'sideBar.background');
		return Array.from({ length: rows }, (_, y) => {
			if (y === 0) { return line('EXPLORER'); }
			if (y === 1) { return line('⌄ ' + path.basename(this.folder).toUpperCase(), bg, true); }
			const name = this.files[y - 2];
			return name === undefined ? line('') : line('  ' + name, name.slice(2) === this.doc.name ? selected : bg);
		});
	}

	private tabs(width: number): Row {
		const strip = this.theme.color('editorGroupHeader.tabsBackground');
		const row = this.documents.flatMap((doc, i): Row => {
			const active = i === this.active;
			const bg = this.theme.color(active ? 'tab.activeBackground' : 'tab.inactiveBackground');
			return [
				{ text: active ? '▎' : ' ', fg: this.theme.color('tab.activeBorderTop'), bg },
				{ text: `${sanitize(doc.name)} ${doc.dirty ? '●' : '×'} `, fg: this.theme.color(active ? 'tab.activeForeground' : 'tab.inactiveForeground'), bg },
			];
		});
		return pad(row, width, strip);
	}

	private breadcrumb(width: number): Row {
		const bg = this.theme.color('breadcrumb.background');
		return pad([{ text: `  ${sanitize(path.basename(this.folder))} › ${sanitize(this.doc.name)}`, fg: this.theme.color('breadcrumb.foreground'), bg }], width, bg);
	}

	private editorLine(lineNumber: number, width: number): Row {
		const { model, highlighter, line } = this.doc;
		const current = lineNumber === line;
		const bg = this.theme.color(current ? 'editor.lineHighlightBackground' : 'editor.background');
		if (lineNumber > model.getLineCount()) { return pad([], width, bg); }
		const text = model.getLineContent(lineNumber);
		const row: Row = [{ text: String(lineNumber).padStart(GUTTER_WIDTH - 2) + '  ', fg: this.theme.color(current ? 'editorLineNumber.activeForeground' : 'editorLineNumber.foreground'), bg }];
		let column = 0;
		highlighter.tokens(lineNumber).forEach((token, i, tokens) => {
			const part = expandTabs(text.slice(token.start, tokens[i + 1]?.start ?? text.length), column);
			column += cellWidth(part);
			row.push({ text: part, fg: token.fg, bg, bold: token.bold, italic: token.italic, underline: token.underline });
		});
		return pad(row, width, bg);
	}

	private statusBar(): Row {
		const bg = this.theme.color('statusBar.background'), fg = this.theme.color('statusBar.foreground');
		const right = `Ln ${this.doc.line}, Col ${this.doc.column}  Spaces: 4  UTF-8  LF  TypeScript `;
		const remote: Span = { text: ' >< ', fg: this.theme.color('statusBarItem.prominentForeground'), bg: this.theme.color('statusBarItem.remoteBackground') };
		return [remote, ...pad([{ text: ' ⑂ main  ⊘ 0 ⚠ 0', fg, bg }], this.cols - 4 - right.length, bg), { text: right, fg, bg }];
	}
}

function expandTabs(text: string, column: number): string {
	let out = '';
	for (const part of text.split(/(\t)/)) {
		out += part === '\t' ? ' '.repeat(TAB_SIZE - (column + cellWidth(out)) % TAB_SIZE) : sanitize(part);
	}
	return out;
}

const displayWidth = (text: string) => cellWidth(expandTabs(text, 0));

/** Przycina lub dopełnia wiersz do podanej liczby komórek, nie dzieląc znaków szerokich. */
function pad(row: Row, width: number, bg: string): Row {
	const out: Row = [];
	let used = 0;
	for (const span of row) {
		if (span.text === '') { continue; }
		const w = cellWidth(span.text);
		if (used + w <= width) { out.push(span); used += w; continue; }
		let text = '';
		for (const g of graphemes(span.text)) {
			if (used + g.width > width) { break; }
			text += g.text; used += g.width;
		}
		out.push({ ...span, text });
		break;
	}
	if (used < width) { out.push({ text: ' '.repeat(width - used), fg: bg, bg }); }
	return out;
}
