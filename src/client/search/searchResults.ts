import type { TextRange } from '../../shared/protocol.js';
import { Range, type URI } from '../../upstream/editor.js';
import {
	comparePaths,
	ReplacePattern,
	resultIsMatch,
	type IFileMatch,
	type ITextQuery,
	type ITextSearchResult,
} from '../../upstream/textSearch.js';
import { withPlainLineEnds, type Replacement } from '../editor/document.js';

/** Najdłuższy fragment wiersza na liście wyników, jak w VS Code. */
const MAX_PREVIEW_CHARS = 250;

/**
 * Trafienie. Odpowiada `searchTreeModel/match.ts` z VS Code; ten moduł przez same typy wczytuje cały czat i notatniki,
 * co podwaja pamięć potrzebną do sprawdzenia typów.
 */
export class Match {
	private readonly text: string;
	private readonly matchRange: Range;
	private readonly matchId: string;

	constructor(
		readonly file: FileResult,
		/** Wiersze podglądu; `preview` wskazuje w nich trafienie, a `source` w pliku. */
		private readonly lines: readonly string[],
		private readonly preview: TextRange,
		source: TextRange,
	) {
		const { startLineNumber, startColumn, endLineNumber, endColumn } = source;
		this.matchRange = new Range(startLineNumber + 1, startColumn + 1, endLineNumber + 1, endColumn + 1);
		const matched = lines.slice(preview.startLineNumber, preview.endLineNumber + 1);
		// Najpierw koniec: w jednym wierszu obcięcie początku przesunęłoby kolumny.
		matched[matched.length - 1] = matched.at(-1)!.slice(0, preview.endColumn);
		matched[0] = matched[0]!.slice(preview.startColumn);
		this.text = matched.join('\n');
		this.matchId = `${file.resource.path}>${this.matchRange.toString()}${this.text}`;
	}

	id(): string {
		return this.matchId;
	}
	range(): Range {
		return this.matchRange;
	}

	/** Całe wiersze, w których jest trafienie. */
	get matchedLines(): readonly string[] {
		return this.lines.slice(this.preview.startLineNumber, this.preview.endLineNumber + 1);
	}

	/** Pierwszy wiersz trafienia z tym, co je otacza. */
	get excerpt(): { readonly before: string; readonly inside: string; readonly after: string } {
		const line = this.lines[this.preview.startLineNumber]!,
			{ startColumn, endColumn, startLineNumber, endLineNumber } = this.preview,
			end = startLineNumber === endLineNumber ? endColumn : line.length;
		return {
			before: line.slice(0, startColumn),
			inside: line.slice(startColumn, end).slice(0, MAX_PREVIEW_CHARS),
			after: line.slice(end).slice(0, MAX_PREVIEW_CHARS),
		};
	}

	get replacement(): Replacement {
		return { range: this.matchRange, expected: this.text, text: this.replaceString };
	}

	/** Wyrażenie, które sprawdza też otoczenie, np. `a(?=b)`, pasuje dopiero do całego wiersza, a `$` nie pasuje przed `\r`. */
	get replaceString(): string {
		const { replacePattern, preserveCase } = this.file.results,
			context = this.lines.join('\n');
		for (const text of [this.text, withPlainLineEnds(this.text), context, withPlainLineEnds(context)]) {
			const replaced = replacePattern.getReplaceString(text, preserveCase);
			if (replaced !== null) {
				return replaced;
			}
		}
		return replacePattern.pattern;
	}
}

export class FileResult {
	isExpanded = true;
	private found = new Map<string, Match>();
	private readonly dismissed = new Set<string>();

	constructor(
		readonly resource: URI,
		readonly results: SearchResults,
	) {}

	get matches(): Match[] {
		return [...this.found.values()];
	}
	get count(): number {
		return this.found.size;
	}

	add(results: readonly ITextSearchResult[]): void {
		for (const result of results) {
			if (!resultIsMatch(result)) {
				continue;
			}
			const lines = result.previewText.split('\n');
			for (const { source, preview } of result.rangeLocations) {
				const match = new Match(this, lines, preview, source);
				if (!this.dismissed.has(match.id())) {
					this.found.set(match.id(), match);
				}
			}
		}
	}

	set(results: readonly ITextSearchResult[]): void {
		this.found = new Map();
		this.add(results);
	}

	/** Usunięte trafienie nie wraca po ponownym przeszukaniu pliku. */
	dismiss(match: Match): void {
		this.dismissed.add(match.id());
		this.found.delete(match.id());
	}
}

export type ResultItem = FileResult | Match;

/** Wyniki jednego wyszukiwania w kolejności ścieżek, jako lista z rozwijanymi plikami. */
export class SearchResults {
	private readonly files: FileResult[] = [];
	private readonly byPath = new Map<string, FileResult>();
	private visible: ResultItem[] | undefined;
	private focusedItem: ResultItem | undefined;
	private replaceText = '';
	/** Szukanie się nie skończyło, więc trafień może być więcej. */
	isIncomplete = true;
	preserveCase = false;
	replacePattern: ReplacePattern;

	constructor(readonly query: ITextQuery) {
		this.replacePattern = new ReplacePattern('', query.contentPattern);
	}

	set replaceString(text: string) {
		if (text !== this.replaceText) {
			this.replaceText = text;
			this.replacePattern = new ReplacePattern(text, this.query.contentPattern);
		}
	}

	get allFiles(): readonly FileResult[] {
		return this.files;
	}
	get matchCount(): number {
		return this.files.reduce((sum, file) => sum + file.count, 0);
	}
	/** Widoczne wiersze od góry do dołu. */
	get items(): readonly ResultItem[] {
		return (this.visible ??= this.files.flatMap((file): ResultItem[] => (file.isExpanded ? [file, ...file.matches] : [file])));
	}
	get focused(): ResultItem | undefined {
		return this.focusedItem ?? this.items[0];
	}

	fileAt(resource: URI): FileResult | undefined {
		return this.byPath.get(resource.path);
	}

	add({ resource, results = [] }: IFileMatch): void {
		let file = this.byPath.get(resource.path);
		if (!file) {
			file = new FileResult(resource, this);
			this.byPath.set(resource.path, file);
			this.files.splice(this.indexFor(resource.path), 0, file);
		}
		file.add(results);
		this.visible = undefined;
	}

	/** Zastępuje trafienia w pliku, który się zmienił. */
	refresh(file: FileResult, results: readonly ITextSearchResult[]): void {
		this.keepingFocus(() => {
			file.set(results);
			this.removeEmpty(file);
		});
	}

	remove(...items: readonly ResultItem[]): void {
		this.keepingFocus(() => {
			for (const item of items) {
				if (item instanceof Match) {
					item.file.dismiss(item);
					this.removeEmpty(item.file);
				} else {
					this.removeFile(item);
				}
			}
		});
	}

	focus(item: ResultItem | undefined): void {
		if (item) {
			this.focusedItem = item;
		}
	}

	move(delta: number): void {
		const { items } = this,
			index = items.indexOf(this.focused!);
		this.focus(items[Math.min(items.length - 1, Math.max(0, index + delta))]);
	}

	/** Przechodzi do sąsiedniego trafienia, także w zwiniętym pliku. Za ostatnim jest pierwsze. */
	moveToMatch(delta: 1 | -1): Match | undefined {
		const all = this.files.flatMap(file => file.matches),
			{ focusedItem } = this;
		const index =
			focusedItem instanceof Match
				? all.indexOf(focusedItem) + delta
				: // Bez wybranego trafienia pierwsze w pliku jest następne, a ostatnie w pliku wcześniejszym poprzednie.
					(focusedItem ? all.findIndex(match => match.file === focusedItem) : 0) + (delta > 0 ? 0 : -1);
		const match = all.at(index % all.length);
		if (match) {
			this.setExpanded(match.file, true);
			this.focus(match);
		}
		return match;
	}

	setExpanded(file: FileResult, isExpanded: boolean): void {
		if (file.isExpanded === isExpanded) {
			return;
		}
		file.isExpanded = isExpanded;
		this.visible = undefined;
		if (!isExpanded && this.focusedItem instanceof Match && this.focusedItem.file === file) {
			this.focusedItem = file;
		}
	}

	collapseOrFocusParent(): void {
		const item = this.focused;
		if (item instanceof Match) {
			this.focus(item.file);
		} else if (item) {
			this.setExpanded(item, false);
		}
	}

	expandOrFocusChild(): void {
		const item = this.focused;
		if (item instanceof FileResult) {
			if (item.isExpanded) {
				this.focus(item.matches[0]);
			} else {
				this.setExpanded(item, true);
			}
		}
	}

	private indexFor(path: string): number {
		let low = 0,
			high = this.files.length;
		while (low < high) {
			const middle = (low + high) >> 1;
			if (comparePaths(this.files[middle]!.resource.path, path) < 0) {
				low = middle + 1;
			} else {
				high = middle;
			}
		}
		return low;
	}

	private removeEmpty(file: FileResult): void {
		if (!file.count) {
			this.removeFile(file);
		}
	}

	private removeFile(file: FileResult): void {
		const index = this.files.indexOf(file);
		if (index >= 0) {
			this.files.splice(index, 1);
			this.byPath.delete(file.resource.path);
		}
	}

	/**
	 * Gdy wybrany wiersz znika, wybrany staje się następny tego samego rodzaju, a gdy go nie ma, ostatni. Odświeżenie
	 * pliku tworzy nowe trafienia, więc w tym samym pliku następne wyznacza położenie, a nie obiekt.
	 */
	private keepingFocus(change: () => void): void {
		const before = this.items,
			previous = this.focusedItem,
			index = previous ? before.indexOf(previous) : -1;
		change();
		this.visible = undefined;
		if (!previous) {
			return;
		}
		const { items } = this,
			known = new Set(items),
			id = previous instanceof Match ? previous.id() : undefined;
		this.focusedItem =
			items.find(item => item === previous || (id !== undefined && item instanceof Match && item.id() === id)) ??
			(previous instanceof Match ? nextInFile(previous, known) : undefined) ??
			before.slice(index + 1).find(item => known.has(item) && item instanceof Match === previous instanceof Match) ??
			items.findLast(item => item instanceof Match === previous instanceof Match) ??
			items[0];
	}
}

/** Pierwsze widoczne trafienie w tym samym pliku, nie wcześniejsze niż podane. */
function nextInFile(previous: Match, visible: ReadonlySet<ResultItem>): Match | undefined {
	const start = previous.range().getStartPosition();
	return previous.file.matches.find(match => visible.has(match) && start.isBeforeOrEqual(match.range().getStartPosition()));
}
