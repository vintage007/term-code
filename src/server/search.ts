import * as path from 'node:path';
import { EXCLUDED_NAMES, SEARCH_EXCLUDED_NAMES } from '../shared/exclude.js';
import { FILE_LISTING_TIMEOUT_MS, MAX_FILE_LISTS, MAX_FILE_PATTERN_LENGTH, MAX_FILE_RESULTS, MAX_LISTED_FILES } from '../shared/limits.js';
import type { FileSearchQuery, FileSearchResult } from '../shared/protocol.js';
import {
	CancellationToken,
	FileSearchEngine,
	QueryType,
	SearchService,
	URI,
	type IFileQuery,
	type IProgressMessage,
	type IRawFileMatch,
	type ISearchEngineSuccess,
	type IServerChannel,
} from '../upstream/search.js';

/** Klucze tworzy VS Code, np. `id#1`. */
const CACHE_KEY = /^[\w#-]{1,64}$/;
const EXCLUDE_PATTERN = Object.fromEntries([...EXCLUDED_NAMES, ...SEARCH_EXCLUDED_NAMES].map(name => [`**/${name}`, true]));

/** Wczytuje listę plików przez ripgrep. Oryginał nie ma limitów, gdy wyniki są sortowane. */
class BoundedFileSearchEngine extends FileSearchEngine {
	constructor(
		query: IFileQuery,
		threads: number | undefined,
		private readonly reportIncomplete: () => void,
	) {
		super({ ...query, maxResults: MAX_LISTED_FILES }, threads);
	}

	override search(
		onResult: (result: IRawFileMatch) => void,
		onProgress: (progress: IProgressMessage) => void,
		done: (error: Error | null, complete: ISearchEngineSuccess) => void,
	): void {
		const timer = setTimeout(() => {
			this.reportIncomplete();
			this.cancel();
		}, FILE_LISTING_TIMEOUT_MS);
		super.search(onResult, onProgress, (error, complete) => {
			clearTimeout(timer);
			if (complete.limitHit) {
				this.reportIncomplete();
			}
			done(error, complete);
		});
	}
}

/** Wyszukiwanie plików po nazwie: dopasowanie, kolejność i pamięć podręczna są z VS Code. */
export class FileSearch {
	private readonly service = new SearchService();
	/** Klucze list plików w pamięci, od najstarszego. */
	private readonly lists = new Map<string, { isIncomplete: boolean }>();

	async search({ folder, pattern, cacheKey }: FileSearchQuery, token: CancellationToken): Promise<FileSearchResult> {
		const list = this.lists.get(cacheKey) ?? this.addList(cacheKey);
		const query: IFileQuery = {
			type: QueryType.File,
			folderQueries: [
				{
					folder: URI.file(folder),
					// Domyślne `search.useIgnoreFiles`, `useGlobalIgnoreFiles`, `useParentIgnoreFiles` i `followSymlinks`.
					disregardIgnoreFiles: false,
					disregardGlobalIgnoreFiles: true,
					disregardParentIgnoreFiles: true,
					ignoreSymlinks: false,
				},
			],
			excludePattern: EXCLUDE_PATTERN,
			filePattern: pattern,
			cacheKey,
			sortByScore: true,
			maxResults: pattern ? MAX_FILE_RESULTS : 0,
		};
		class Engine extends BoundedFileSearchEngine {
			constructor(config: IFileQuery, threads?: number) {
				super(config, threads, () => (list.isIncomplete = true));
			}
		}
		const paths: string[] = [];
		await this.service.doFileSearchWithEngine(
			Engine,
			query,
			progress => {
				if (Array.isArray(progress)) {
					paths.push(...progress.map(match => path.relative(folder, match.path)));
				}
			},
			token,
		);
		return { paths, isIncomplete: list.isIncomplete };
	}

	async forget(cacheKey: string): Promise<void> {
		this.lists.delete(cacheKey);
		await this.service.clearCache(cacheKey);
	}

	private addList(cacheKey: string): { isIncomplete: boolean } {
		const [oldest] = this.lists.keys();
		if (oldest !== undefined && this.lists.size >= MAX_FILE_LISTS) {
			void this.forget(oldest);
		}
		const list = { isIncomplete: false };
		this.lists.set(cacheKey, list);
		return list;
	}
}

export class SearchChannel implements IServerChannel<unknown> {
	private readonly files = new FileSearch();

	async call<T>(_context: unknown, command: string, argument?: unknown, token = CancellationToken.None): Promise<T> {
		switch (command) {
			case 'files':
				return (await this.files.search(parseQuery(argument), token)) as T;
			case 'forgetFiles':
				return (await this.files.forget(parseCacheKey(argument))) as T;
			default:
				throw new Error(`Nieznane polecenie ${command}`);
		}
	}

	listen(): never {
		throw new Error('Kanał nie ma zdarzeń');
	}
}

function parseQuery(argument: unknown): FileSearchQuery {
	const { folder, pattern, cacheKey } = (argument ?? {}) as Partial<Record<keyof FileSearchQuery, unknown>>;
	if (typeof folder !== 'string' || !path.isAbsolute(folder) || typeof pattern !== 'string' || pattern.length > MAX_FILE_PATTERN_LENGTH) {
		throw new Error('Niepoprawne zapytanie o pliki');
	}
	return { folder, pattern, cacheKey: parseCacheKey(cacheKey) };
}

function parseCacheKey(value: unknown): string {
	if (typeof value !== 'string' || !CACHE_KEY.test(value)) {
		throw new Error('Niepoprawny klucz listy plików');
	}
	return value;
}
