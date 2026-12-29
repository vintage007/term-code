import type { FileSearchResult } from '../../shared/protocol.js';
import { MAX_FILE_PATTERN_LENGTH, MAX_FILE_RESULTS } from '../../shared/limits.js';
import type { IDisposable, URI } from '../../upstream/editor.js';
import {
	createItemsByFuzzyScoreComparator,
	extractRangeFromFilter,
	FileQueryCacheState,
	PickerQuickAccessProvider,
	prepareQuery,
	QueryType,
	quickPickItemScorerAccessor,
	QuickPickItemScorerAccessor,
	ResourceSet,
	scoreItemFuzzy,
	type CancellationToken,
	type DisposableStore,
	type FastAndSlowPicks,
	type FuzzyScorerCache,
	type IPickerQuickAccessItem,
	type IPreparedQuery,
	type IQuickPick,
	type IRange,
	type Picks,
} from '../../upstream/quickInput.js';

/** Tyle czekamy na wyniki z serwera, zanim pokażemy samą historię. Dzięki temu lista nie miga. */
const MERGE_DELAY_MS = 200;
const INCOMPLETE = 'This folder has too many files to search them all. Type a full path to open a file that is missing here.';

export interface QuickOpenHost {
	/** Otwarty katalog, o ile program nie otworzył samego pliku. */
	folder(): URI | undefined;
	/** Od ostatnio używanego. */
	recentFiles(): readonly URI[];
	open(file: URI, range: IRange | undefined): void;
	isFile(path: string): Promise<boolean>;
	fileUri(path: string): URI;
	search(folder: URI, pattern: string, cacheKey: string, token?: CancellationToken): Promise<FileSearchResult>;
	forget(cacheKey: string): Promise<void>;
	reportError(message: string): void;
}

interface FilePick extends IPickerQuickAccessItem {
	readonly resource: URI;
}
type Picker = IQuickPick<FilePick, { useSeparators: true }>;

const labelOnlyAccessor = new QuickPickItemScorerAccessor({ skipDescription: true });

/** Szybkie otwieranie plików. Odpowiada `anythingQuickAccess.ts` z VS Code bez symboli, linków i czatu. */
export class QuickOpen extends PickerQuickAccessProvider<FilePick> {
	private picker: Picker | undefined;
	private fileList: FileQueryCacheState | undefined;
	private listedFolder: string | undefined;
	private scores: FuzzyScorerCache = {};
	/** Filtr, którego pełne wyniki są już na liście. */
	private shownFilter: string | undefined;
	private range: IRange | undefined;

	constructor(private readonly host: QuickOpenHost) {
		super('', { noResultsPick: { label: 'No matching results' } as FilePick });
	}

	override provide(picker: Picker, token: CancellationToken): IDisposable {
		this.picker = picker;
		this.scores = {};
		this.shownFilter = undefined;
		const folder = this.host.folder();
		this.fileList = folder && this.loadFileList(folder);
		return super.provide(picker, token);
	}

	protected override _getPicks(
		text: string,
		_disposables: DisposableStore,
		token: CancellationToken,
	): Picks<FilePick> | FastAndSlowPicks<FilePick> | null {
		// Dopisek `:12` lub `:12:5` wskazuje miejsce w pliku.
		const withRange = extractRangeFromFilter(text),
			filter = withRange?.filter ?? text;
		this.range = withRange?.range;
		if (filter === this.shownFilter) {
			return null;
		}
		this.shownFilter = undefined;

		const query = prepareQuery(filter),
			recent = this.recentPicks(query);
		return {
			picks: recent.length ? [{ type: 'separator', label: 'recently opened' }, ...recent] : [],
			additionalPicks: this.filePicks(query, new ResourceSet(recent.map(pick => pick.resource)), token).then(picks => {
				if (!token.isCancellationRequested) {
					this.shownFilter = filter;
				}
				return picks;
			}),
			mergeDelay: MERGE_DELAY_MS,
		};
	}

	/** Lista plików wczytuje się raz na otwarcie. Dopóki nowa nie jest gotowa, działa poprzednia. */
	private loadFileList(folder: URI): FileQueryCacheState {
		// Lista innego katalogu wskazywałaby pliki, których w tym nie ma.
		const previous = this.listedFolder === folder.path ? this.fileList : undefined;
		this.listedFolder = folder.path;
		return new FileQueryCacheState(
			cacheKey => ({ type: QueryType.File, folderQueries: [{ folder }], cacheKey }),
			({ cacheKey }) => this.host.search(folder, '', cacheKey!).catch(error => this.host.reportError(error.message)),
			cacheKey => this.host.forget(cacheKey),
			previous,
		).load();
	}

	private recentPicks(query: IPreparedQuery): FilePick[] {
		const picks = this.host.recentFiles().map(file => this.toPick(file));
		if (!query.normalized) {
			return picks;
		}
		const accessor = query.containsPathSeparator ? quickPickItemScorerAccessor : labelOnlyAccessor;
		return this.matching(picks, query, false, accessor).sort(createItemsByFuzzyScoreComparator(query, false, accessor, this.scores));
	}

	private async filePicks(query: IPreparedQuery, excluded: ResourceSet, token: CancellationToken): Promise<Picks<FilePick>> {
		if (!query.normalized) {
			return [];
		}
		const typedPath = query.containsPathSeparator ? await this.findTypedPath(query.original) : undefined;
		if (typedPath?.isAbsolute) {
			return excluded.has(typedPath.file) ? [] : [this.toPick(typedPath.file)];
		}
		const found = await this.searchFiles(query, token);
		if (token.isCancellationRequested) {
			return [];
		}
		// Wpisana ścieżka działa także dla plików, które wyszukiwanie pomija.
		const files = new ResourceSet(typedPath ? [typedPath.file, ...found] : found);
		const picks = Array.from(files)
			.filter(file => !excluded.has(file))
			.map(file => this.toPick(file));
		const best = this.matching(picks, query, true, quickPickItemScorerAccessor)
			.sort(createItemsByFuzzyScoreComparator(query, true, quickPickItemScorerAccessor, this.scores))
			.slice(0, MAX_FILE_RESULTS);
		return best.length ? [{ type: 'separator', label: 'file results' }, ...best] : [];
	}

	private async searchFiles(query: IPreparedQuery, token: CancellationToken): Promise<URI[]> {
		const folder = this.host.folder();
		if (!folder || !this.fileList || query.original.length > MAX_FILE_PATTERN_LENGTH) {
			return [];
		}
		const { cacheKey } = this.fileList;
		const search = async (pattern: string): Promise<FileSearchResult> => this.host.search(folder, pattern, cacheKey, token);
		try {
			// Przy kilku słowach serwer szuka pierwszego, a resztę sprawdza `matching`.
			const { paths, isIncomplete } = await search(query.values?.[0]?.original ?? query.original);
			const more = query.values && query.values.length > 1 && paths.length >= MAX_FILE_RESULTS ? (await search(query.original)).paths : [];
			if (this.picker && !token.isCancellationRequested) {
				this.picker.validationMessage = isIncomplete ? INCOMPLETE : undefined;
			}
			return [...paths, ...more].map(path => this.host.fileUri(`${folder.path.replace(/\/$/, '')}/${path}`));
		} catch (error) {
			if (!token.isCancellationRequested) {
				this.host.reportError(`Unable to search for files: ${error.message}`);
			}
			return [];
		}
	}

	private async findTypedPath(path: string): Promise<{ readonly file: URI; readonly isAbsolute: boolean } | undefined> {
		const isAbsolute = path.startsWith('/'),
			folder = this.host.folder();
		const file = isAbsolute ? path : folder && `${folder.path.replace(/\/$/, '')}/${path}`;
		return file && (await this.host.isFile(file)) ? { file: this.host.fileUri(file), isAbsolute } : undefined;
	}

	private matching(
		picks: readonly FilePick[],
		query: IPreparedQuery,
		allowNonContiguousMatches: boolean,
		accessor: QuickPickItemScorerAccessor,
	): FilePick[] {
		return picks.flatMap(pick => {
			const { score, labelMatch, descriptionMatch } = scoreItemFuzzy(pick, query, allowNonContiguousMatches, accessor, this.scores);
			return score ? [{ ...pick, highlights: { label: labelMatch, description: descriptionMatch } }] : [];
		});
	}

	private toPick(file: URI): FilePick {
		const slash = file.path.lastIndexOf('/'),
			parent = file.path.slice(0, slash) || '/',
			root = this.host.folder()?.path.replace(/\/$/, '');
		const isInFolder = root !== undefined && `${parent}/`.startsWith(`${root}/`);
		return {
			resource: file,
			label: file.path.slice(slash + 1),
			description: isInFolder ? parent.slice(root.length + 1) : parent,
			accept: () => this.host.open(file, this.range),
		};
	}
}
