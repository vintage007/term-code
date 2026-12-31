import type { IDisposable } from '../../upstream/editor.js';
import { ModelDecorationOptions } from '../../upstream/textSearch.js';
import type { TextDocument } from '../editor/document.js';
import { Match, type SearchResults } from './searchResults.js';

/** The same classes as for find in a file, so the editor draws them the same way. */
const FOUND = ModelDecorationOptions.register({ description: 'search-find-match', className: 'findMatch' }),
	CURRENT = ModelDecorationOptions.register({ description: 'search-current-find-match', className: 'currentFindMatch', zIndex: 13 });

/** Highlights matches from the search view in open files. */
export class SearchHighlights implements IDisposable {
	private decorations = new Map<TextDocument, string[]>();

	constructor(private readonly documents: () => readonly TextDocument[]) {}

	/** Without results removes the highlights. */
	update(results: SearchResults | undefined): void {
		const decorations = new Map<TextDocument, string[]>();
		for (const document of this.documents()) {
			const matches = results?.fileAt(document.uri)?.matches ?? [];
			const next = matches.map(match => ({
				range: match.range(),
				options: results?.focused instanceof Match && results.focused.id() === match.id() ? CURRENT : FOUND,
			}));
			const previous = this.decorations.get(document) ?? [];
			if (previous.length || next.length) {
				decorations.set(document, document.editor.model.deltaDecorations(previous, next));
			}
		}
		this.decorations = decorations;
	}

	dispose(): void {
		this.update(undefined);
	}
}
