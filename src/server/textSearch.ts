import { MAX_FILE_BYTES, MAX_TEXT_MATCHES, TEXT_SEARCH_TIMEOUT_MS } from '../shared/limits.js';
import { logEntry } from '../shared/log.js';
import type { TextSearchEvent, TextSearchFile, TextSearchQuery } from '../shared/protocol.js';
import type { ILogService } from '../upstream/log.js';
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
import { toFolderOptions } from './fileSearch.js';

/** Searches from the first listener until the last one is unregistered, like `SearchService.textSearch` from VS Code. */
export function searchText(query: TextSearchQuery, log: ILogService, timeout = TEXT_SEARCH_TIMEOUT_MS): Event<TextSearchEvent> {
	const cancellation = new CancellationTokenSource();
	const emitter = new Emitter<TextSearchEvent>({
		onDidAddFirstListener: () => void run(query, cancellation, timeout, log, event => emitter.fire(event)),
		onDidRemoveLastListener: () => cancellation.cancel(),
	});
	return emitter.event;
}

async function run(
	query: TextSearchQuery,
	cancellation: CancellationTokenSource,
	timeout: number,
	log: ILogService,
	report: (event: TextSearchEvent) => void,
): Promise<void> {
	const { isRegExp, isCaseSensitive, isWordMatch, isMultiline } = query,
		folders = query.folders.map(({ path }) => path),
		start = performance.now();
	let timedOut = false,
		foundFiles = 0;
	const logEnd = (result: object): void =>
		// Without the searched text: people also search for passwords.
		log.info(
			logEntry('search.text', {
				...{ folders, isRegExp, isCaseSensitive, isWordMatch, isMultiline, files: foundFiles },
				...{ ms: Math.round(performance.now() - start), isCancelled: cancellation.token.isCancellationRequested, ...result },
			}),
		);
	const timer = setTimeout(() => {
		timedOut = true;
		cancellation.cancel();
	}, timeout);
	try {
		const { limitHit, messages } = await new TextSearchEngineAdapter(toEngineQuery(query)).search(
			cancellation.token,
			files => {
				foundFiles += files.length;
				report({ type: 'files', files: files.map(toFile) });
			},
			// The engine's messages contain the search text and paths, and we do not log those.
			() => undefined,
		);
		logEnd({ limitHit, timedOut });
		report({ type: 'done', limitHit, timedOut, warnings: messages.map(({ text }) => text) });
	} catch (error) {
		const { message } = deserializeSearchError(error);
		// The message of a wrong regular expression repeats it.
		logEnd({ isFailed: true });
		report({ type: 'error', message });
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
			...toFolderOptions(query),
			folder: URI.file(path),
			includePattern: toExpression(includes),
			excludePattern: [{ pattern: { ...excludes } }],
			ignoreGlobCase,
		})),
		includePattern: toExpression(query.includes),
		excludePattern: { ...query.excludes },
		ignoreGlobCase,
		maxResults: MAX_TEXT_MATCHES,
		// The program will not open larger files, and a very long line would have to fit in the server's memory.
		maxFileSize: MAX_FILE_BYTES,
		previewOptions: { matchLines: 1, charsPerLine: query.charsPerLine },
	};
}

const toExpression = (globs: readonly string[] | undefined): Record<string, boolean> | undefined =>
	globs && Object.fromEntries(globs.map(glob => [glob, true]));

const toFile = ({ path, results = [] }: ISerializedFileMatch): TextSearchFile => ({ path, results: results as ITextSearchMatch[] });
