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

/** The longest part of a line on the list of results, as in VS Code. */
const MAX_PREVIEW_CHARS = 250;

/**
 * A match. Corresponds to `searchTreeModel/match.ts` from VS Code; that module loads the whole chat and notebooks through types alone,
 * which doubles the memory needed to check types.
 */
export class Match {
	private readonly text: string;
	private readonly matchRange: Range;
	private readonly matchId: string;

	constructor(
		readonly file: FileResult,
		/** The lines of the preview; `preview` points to the match in them, and `source` in the file. */
		private readonly lines: readonly string[],
		private readonly preview: TextRange,
		source: TextRange,
	) {
		const { startLineNumber, startColumn, endLineNumber, endColumn } = source;
		this.matchRange = new Range(startLineNumber + 1, startColumn + 1, endLineNumber + 1, endColumn + 1);
		const matched = lines.slice(preview.startLineNumber, preview.endLineNumber + 1);
		// The end first: within one line, cutting the start would shift the columns.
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

	/** The whole lines that contain the match. */
	get matchedLines(): readonly string[] {
		return this.lines.slice(this.preview.startLineNumber, this.preview.endLineNumber + 1);
	}

	/** The first line of the match with what surrounds it. */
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

	/** An expression that also checks the surroundings, e.g. `a(?=b)`, matches only the whole line, and `$` does not match before `\r`. */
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

	/** A removed match does not come back after the file is searched again. */
	dismiss(match: Match): void {
		this.dismissed.add(match.id());
		this.found.delete(match.id());
	}
}

export type ResultItem = FileResult | Match;

/** The results of one search in the order of paths, as a list with expandable files. */
export class SearchResults {
	private readonly files: FileResult[] = [];
	private readonly byPath = new Map<string, FileResult>();
	private visible: ResultItem[] | undefined;
	private focusedItem: ResultItem | undefined;
	private replaceText = '';
	/** The search did not finish, so there may be more matches. */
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
	/** The visible lines from top to bottom. */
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

	/** Replaces the matches in a file that has changed. */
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

	/** Goes to a neighboring match, also in a collapsed file. After the last one comes the first. */
	moveToMatch(delta: 1 | -1): Match | undefined {
		const all = this.files.flatMap(file => file.matches),
			{ focusedItem } = this;
		const index =
			focusedItem instanceof Match
				? all.indexOf(focusedItem) + delta
				: // Without a selected match the next one is the first in the file, and the previous one the last in the preceding file.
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
	 * When the selected line disappears, the next one of the same kind becomes selected, and if there is none, the last. Refreshing a file
	 * creates new matches, so within the same file the position decides which one is next, not the object.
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

/** The first visible match in the same file, not earlier than the given one. */
function nextInFile(previous: Match, visible: ReadonlySet<ResultItem>): Match | undefined {
	const start = previous.range().getStartPosition();
	return previous.file.matches.find(match => visible.has(match) && start.isBeforeOrEqual(match.range().getStartPosition()));
}
