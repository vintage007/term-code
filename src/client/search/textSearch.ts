import { EXCLUDED_NAMES, SEARCH_EXCLUDED_NAMES, toGlobs } from '../../shared/exclude.js';
import { MAX_PREVIEW_CHARS, MAX_TEXT_MATCHES } from '../../shared/limits.js';
import type { TextSearchEvent, TextSearchQuery } from '../../shared/protocol.js';
import {
	Disposable,
	DisposableStore,
	NullLogService,
	NullTelemetryService,
	type IConfigurationService,
	type IModelService,
	type URI,
} from '../../upstream/editor.js';
import {
	CancellationError,
	editorMatchesToTextSearchResults,
	isFileMatch,
	QueryBuilder,
	SearchProviderType,
	SearchService,
	TextSearchCompleteMessageType,
	toWorkspaceFolder,
	UriIdentityService,
	USUAL_WORD_SEPARATORS,
	WorkbenchState,
	type CancellationToken,
	type IEditorGroupsService,
	type IEditorService,
	type IExpression,
	type IExtensionService,
	type IFileMatch,
	type IPathService,
	type ISearchComplete,
	type ISearchConfiguration,
	type ISearchResultProvider,
	type ITextQuery,
	type ITextSearchResult,
	type IWorkspaceContextService,
} from '../../upstream/textSearch.js';
import { serverUri, type ServerConnection } from '../connection.js';
import type { TextDocument } from '../editor/document.js';

const PREVIEW_CHARS = 1_000;

/** Domyślne ustawienia VS Code. Ustawienia użytkownika jeszcze nie są obsługiwane. */
const SETTINGS = {
	editor: { wordSeparators: USUAL_WORD_SEPARATORS },
	files: { exclude: toExpression(toGlobs(EXCLUDED_NAMES)) },
	search: {
		exclude: toExpression(toGlobs(SEARCH_EXCLUDED_NAMES)),
		useIgnoreFiles: true,
		useGlobalIgnoreFiles: false,
		useParentIgnoreFiles: false,
		followSymlinks: true,
	},
} as unknown as ISearchConfiguration;

/** To, co użytkownik wpisał i włączył w widoku wyszukiwania. */
export interface SearchInput {
	readonly pattern: string;
	readonly isRegExp: boolean;
	readonly isCaseSensitive: boolean;
	readonly isWordMatch: boolean;
	readonly includes: string;
	readonly excludes: string;
	/** Pomija pliki z `.gitignore` i domyślnie wykluczone. */
	readonly useExcludeSettings: boolean;
}

export interface SearchOutcome {
	readonly limitHit: boolean;
	/** Wyniki są niepełne: z powodu limitu, czasu albo przerwania. */
	readonly isIncomplete: boolean;
	readonly messages: readonly string[];
}

export interface TextSearchHost {
	/** Otwarty katalog, o ile program nie otworzył samego pliku. */
	folder(): URI | undefined;
	documents(): readonly TextDocument[];
}

/**
 * Szuka w plikach projektu. Zapytania i łączenie wyników z otwartymi plikami są z VS Code: w otwartych szuka klient,
 * bo mogą mieć niezapisane zmiany, a w pozostałych serwer.
 */
export class TextSearch extends Disposable {
	private readonly queryBuilder: QueryBuilder;
	private readonly service: SearchService;

	constructor(
		private readonly host: TextSearchHost,
		private readonly connection: ServerConnection,
	) {
		super();
		const log = new NullLogService(),
			identity = this._register(new UriIdentityService(connection.files));
		const workspace = {
			getWorkspace: () => ({ folders: this.folders.map(toWorkspaceFolder) }),
			getWorkbenchState: () => (host.folder() ? WorkbenchState.FOLDER : WorkbenchState.EMPTY),
		} as unknown as IWorkspaceContextService;
		// Katalogu domowego na serwerze klient nie zna, więc `~` w polach plików nie działa.
		const paths = { resolvedUserHome: undefined, defaultUriScheme: serverUri('/').scheme } as unknown as IPathService;
		const configuration = { getValue: () => SETTINGS } as unknown as IConfigurationService;
		this.queryBuilder = new QueryBuilder(configuration, workspace, {} as IEditorGroupsService, log, paths, identity);

		const models = { getModels: () => host.documents().map(({ editor }) => editor.model) } as unknown as IModelService;
		const editors = {
			get editors() {
				return host.documents().map(({ uri }) => ({ resource: uri }));
			},
		} as unknown as IEditorService;
		const extensions = {
			activateByEvent: async () => undefined,
			whenInstalledExtensionsRegistered: async () => true,
		} as unknown as IExtensionService;
		this.service = this._register(new SearchService(models, editors, NullTelemetryService, log, extensions, connection.files, identity));
		const provider = {
			textSearch: (query, onProgress, token) => this.searchOnServer(query, onProgress, token),
		} as Partial<ISearchResultProvider> as ISearchResultProvider;
		this._register(this.service.registerSearchResultProvider(serverUri('/').scheme, SearchProviderType.text, provider));
	}

	private get folders(): URI[] {
		const folder = this.host.folder();
		return folder ? [folder] : [];
	}

	createQuery({ pattern, isRegExp, isCaseSensitive, isWordMatch, includes, excludes, useExcludeSettings }: SearchInput): ITextQuery {
		const ignoreSettings = !useExcludeSettings || undefined;
		return this.queryBuilder.text({ pattern, isRegExp, isCaseSensitive, isWordMatch }, this.folders, {
			includePattern: includes,
			excludePattern: [{ pattern: excludes }],
			expandPatterns: true,
			disregardIgnoreFiles: ignoreSettings,
			disregardExcludeSettings: ignoreSettings,
			ignoreGlobCase: this.queryBuilder.ignoreGlobCaseForResources(this.folders) || undefined,
			maxResults: MAX_TEXT_MATCHES,
			// Grupy wyrażenia w zamianie wymagają całego dopasowanego wiersza.
			previewOptions: { matchLines: 1, charsPerLine: isRegExp ? MAX_PREVIEW_CHARS : PREVIEW_CHARS },
		});
	}

	async search(query: ITextQuery, token: CancellationToken, onFile: (file: IFileMatch) => void): Promise<SearchOutcome> {
		const [folder] = query.folderQueries;
		if (folder && !(await this.someFolderExists(query))) {
			throw new Error(`Search path not found: ${folder.folder.path}`);
		}
		const { limitHit = false, messages } = await this.service.textSearch(query, token, item => {
			if (isFileMatch(item)) {
				onFile(item);
			}
		});
		return { limitHit, isIncomplete: limitHit || messages.length > 0, messages: messages.map(({ text }) => text) };
	}

	/** Trafienia w otwartym pliku, także niezapisane. */
	searchDocument({ contentPattern, maxResults, previewOptions }: ITextQuery, { editor: { model } }: TextDocument): ITextSearchResult[] {
		const { pattern, isRegExp = false, isCaseSensitive = false, isWordMatch, wordSeparators = null } = contentPattern;
		const matches = model.findMatches(pattern, false, isRegExp, isCaseSensitive, isWordMatch ? wordSeparators : null, false, maxResults);
		return editorMatchesToTextSearchResults(matches, model, previewOptions);
	}

	private async someFolderExists({ folderQueries }: ITextQuery): Promise<boolean> {
		const exist = await Promise.all(folderQueries.map(({ folder }) => this.connection.files.exists(folder)));
		return exist.includes(true);
	}

	private searchOnServer(
		query: ITextQuery,
		onProgress: ((file: IFileMatch) => void) | undefined,
		token: CancellationToken | undefined,
	): Promise<ISearchComplete> {
		return new Promise((resolve, reject) => {
			const disposables = new DisposableStore();
			const handle = (event: TextSearchEvent): void => {
				if (event.type === 'files') {
					for (const { path, results } of event.files) {
						onProgress?.({ resource: serverUri(path), results });
					}
					return;
				}
				disposables.dispose();
				if (event.type === 'error') {
					reject(new Error(event.message));
				} else {
					const messages = event.timedOut
						? [...event.warnings, 'The search took too long and was stopped. The result set only contains a subset of all matches.']
						: event.warnings;
					resolve({
						limitHit: event.limitHit,
						results: [],
						messages: messages.map(text => ({ text, type: TextSearchCompleteMessageType.Warning })),
					});
				}
			};
			const cancellation = token?.onCancellationRequested(() => {
				disposables.dispose();
				reject(new CancellationError());
			});
			if (cancellation) {
				disposables.add(cancellation);
			}
			disposables.add(this.connection.onSearchEvent('text', toServerQuery(query))(handle));
		});
	}
}

function toServerQuery({
	contentPattern,
	folderQueries,
	includePattern,
	excludePattern,
	ignoreGlobCase,
	previewOptions,
}: ITextQuery): TextSearchQuery {
	return {
		pattern: contentPattern.pattern,
		isRegExp: contentPattern.isRegExp ?? false,
		isCaseSensitive: contentPattern.isCaseSensitive ?? false,
		isWordMatch: contentPattern.isWordMatch ?? false,
		isMultiline: contentPattern.isMultiline ?? false,
		folders: folderQueries.map(({ folder, includePattern: includes, excludePattern: excludes = [] }) => ({
			path: folder.path,
			includes: includes && toGlobList(includes),
			excludes: excludes.flatMap(({ pattern }) => toGlobList(pattern)),
		})),
		includes: includePattern && toGlobList(includePattern),
		excludes: toGlobList(excludePattern ?? {}),
		ignoreGlobCase: ignoreGlobCase ?? false,
		useIgnoreFiles: !folderQueries.some(({ disregardIgnoreFiles }) => disregardIgnoreFiles),
		charsPerLine: previewOptions?.charsPerLine ?? PREVIEW_CHARS,
	};
}

function toExpression(globs: readonly string[]): IExpression {
	return Object.fromEntries(globs.map(glob => [glob, true]));
}

/** Warunki zależne od sąsiednich plików mają tylko ustawienia użytkownika, a tych jeszcze nie ma. */
const toGlobList = (expression: IExpression): string[] => Object.keys(expression).filter(glob => expression[glob] === true);
