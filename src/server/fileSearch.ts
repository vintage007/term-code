import * as path from 'node:path';
import { FILE_LISTING_TIMEOUT_MS, MAX_FILE_LISTS, MAX_FILE_RESULTS, MAX_LISTED_FILES } from '../shared/limits.js';
import type { FileSearchQuery, FileSearchResult, SearchScope } from '../shared/protocol.js';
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
} from '../upstream/search.js';

type FolderOptions = Pick<
	IFileQuery['folderQueries'][number],
	'disregardIgnoreFiles' | 'disregardGlobalIgnoreFiles' | 'disregardParentIgnoreFiles' | 'ignoreSymlinks'
>;

export const toFolderOptions = (scope: SearchScope): FolderOptions => ({
	disregardIgnoreFiles: !scope.useIgnoreFiles,
	disregardGlobalIgnoreFiles: !scope.useGlobalIgnoreFiles,
	disregardParentIgnoreFiles: !scope.useParentIgnoreFiles,
	ignoreSymlinks: !scope.followSymlinks,
});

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

	async search({ folder, pattern, cacheKey, excludes, ...scope }: FileSearchQuery, token: CancellationToken): Promise<FileSearchResult> {
		const list = this.lists.get(cacheKey) ?? this.addList(cacheKey);
		const query: IFileQuery = {
			type: QueryType.File,
			folderQueries: [
				{
					folder: URI.file(folder),
					...toFolderOptions(scope),
				},
			],
			excludePattern: { ...excludes },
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
