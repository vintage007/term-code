import { MAX_FILE_BYTES, MAX_TEXT_MATCHES, TEXT_SEARCH_TIMEOUT_MS } from '../shared/limits.js';
import type { TextSearchEvent, TextSearchFile, TextSearchQuery } from '../shared/protocol.js';
import {
	CancellationTokenSource,
	deserializeSearchError,
	Emitter,
	QueryType,
	TextSearchEngineAdapter,
	URI,
	type Event,
	type ISerializedFileMatch,
	type ITextQuery,
	type ITextSearchMatch,
} from '../upstream/search.js';
import { FOLDER_DEFAULTS } from './fileSearch.js';

/** Szuka od pierwszego nasłuchu do wyrejestrowania ostatniego, tak jak `SearchService.textSearch` z VS Code. */
export function searchText(query: TextSearchQuery, timeout = TEXT_SEARCH_TIMEOUT_MS): Event<TextSearchEvent> {
	const cancellation = new CancellationTokenSource();
	const emitter = new Emitter<TextSearchEvent>({
		onDidAddFirstListener: () => void run(query, cancellation, timeout, event => emitter.fire(event)),
		onDidRemoveLastListener: () => cancellation.cancel(),
	});
	return emitter.event;
}

async function run(
	query: TextSearchQuery,
	cancellation: CancellationTokenSource,
	timeout: number,
	report: (event: TextSearchEvent) => void,
): Promise<void> {
	let timedOut = false;
	const timer = setTimeout(() => {
		timedOut = true;
		cancellation.cancel();
	}, timeout);
	try {
		const { limitHit, messages } = await new TextSearchEngineAdapter(toEngineQuery(query)).search(
			cancellation.token,
			files => report({ type: 'files', files: files.map(toFile) }),
			// Komunikaty silnika zawierają szukany tekst i ścieżki, a tych nie zapisujemy w dzienniku.
			() => undefined,
		);
		report({ type: 'done', limitHit, timedOut, warnings: messages.map(({ text }) => text) });
	} catch (error) {
		report({ type: 'error', message: deserializeSearchError(error).message });
	} finally {
		clearTimeout(timer);
	}
}

function toEngineQuery(query: TextSearchQuery): ITextQuery {
	const { pattern, isRegExp, isCaseSensitive, isWordMatch, isMultiline, ignoreGlobCase } = query;
	return {
		type: QueryType.Text,
		contentPattern: { pattern, isRegExp, isCaseSensitive, isWordMatch, isMultiline },
		folderQueries: query.folders.map(({ path, includes, excludes }) => ({
			...FOLDER_DEFAULTS,
			disregardIgnoreFiles: !query.useIgnoreFiles,
			folder: URI.file(path),
			includePattern: toExpression(includes),
			excludePattern: [{ pattern: toExpression(excludes) ?? {} }],
			ignoreGlobCase,
		})),
		includePattern: toExpression(query.includes),
		excludePattern: toExpression(query.excludes),
		ignoreGlobCase,
		maxResults: MAX_TEXT_MATCHES,
		// Większych plików program nie otworzy, a bardzo długi wiersz musiałby zmieścić się w pamięci serwera.
		maxFileSize: MAX_FILE_BYTES,
		previewOptions: { matchLines: 1, charsPerLine: query.charsPerLine },
	};
}

const toExpression = (globs: readonly string[] | undefined): Record<string, boolean> | undefined =>
	globs && Object.fromEntries(globs.map(glob => [glob, true]));

const toFile = ({ path, results = [] }: ISerializedFileMatch): TextSearchFile => ({ path, results: results as ITextSearchMatch[] });
