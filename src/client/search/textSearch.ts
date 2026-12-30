import { MAX_PREVIEW_CHARS, MAX_TEXT_MATCHES } from '../../shared/limits.js';
import type { ExcludeGlobs, FileSearchQuery, TextSearchEvent, TextSearchQuery } from '../../shared/protocol.js';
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
	WorkbenchState,
	type CancellationToken,
	type IEditorGroupsService,
	type IEditorService,
	type IExpression,
	type IExtensionService,
	type IFileMatch,
	type IPathService,
	type ISearchComplete,
	type ISearchResultProvider,
	type ITextQuery,
	type ITextSearchResult,
	type IWorkspaceContextService,
} from '../../upstream/textSearch.js';
import { serverUri, type ServerConnection } from '../connection.js';
import type { TextDocument } from '../editor/document.js';
import type { Settings } from '../settings/settings.js';

const PREVIEW_CHARS = 1_000;

/** What the user typed and turned on in the search view. */
export interface SearchInput {
	readonly pattern: string;
	readonly isRegExp: boolean;
	readonly isCaseSensitive: boolean;
	readonly isWordMatch: boolean;
	readonly includes: string;
	readonly excludes: string;
	/** Skips files listed in `.gitignore` and those excluded by default. */
	readonly useExcludeSettings: boolean;
}

export interface SearchOutcome {
	readonly limitHit: boolean;
	/** The results are incomplete: because of a limit, the time or an interruption. */
	readonly isIncomplete: boolean;
	readonly messages: readonly string[];
}

export interface TextSearchHost {
	/** The open folder, unless the program opened only a file. */
	folder(): URI | undefined;
	documents(): readonly TextDocument[];
}

/**
 * Searches the project files. The queries and merging the results with open files are from VS Code: the client searches open files, because
 * they may have unsaved changes, and the server searches the others.
 */
export class TextSearch extends Disposable {
	private readonly queryBuilder: QueryBuilder;
	private readonly service: SearchService;

	constructor(
		private readonly host: TextSearchHost,
		private readonly connection: ServerConnection,
		private readonly settings: Settings,
	) {
		super();
		const log = new NullLogService(),
			identity = this._register(new UriIdentityService(connection.files));
		const workspace = {
			getWorkspace: () => ({ folders: this.folders.map(toWorkspaceFolder) }),
			getWorkbenchState: () => (host.folder() ? WorkbenchState.FOLDER : WorkbenchState.EMPTY),
		} as unknown as IWorkspaceContextService;
		// The client does not know the home folder on the server, so `~` does not work in the file fields.
		const paths = { resolvedUserHome: undefined, defaultUriScheme: serverUri('/').scheme } as unknown as IPathService;
		this.queryBuilder = new QueryBuilder(
			settings as unknown as IConfigurationService,
			workspace,
			{} as IEditorGroupsService,
			log,
			paths,
			identity,
		);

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
			isSmartCase: this.settings.read('search.smartCase'),
			// Groups of an expression in the replacement require the whole matched line.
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

	/** Matches in an open file, also unsaved ones. */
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
	// The settings are common to all folders. Without a folder there is nothing to search.
	const [scope] = folderQueries;
	return {
		pattern: contentPattern.pattern,
		isRegExp: contentPattern.isRegExp ?? false,
		isCaseSensitive: contentPattern.isCaseSensitive ?? false,
		isWordMatch: contentPattern.isWordMatch ?? false,
		isMultiline: contentPattern.isMultiline ?? false,
		folders: folderQueries.map(({ folder, includePattern: includes, excludePattern: excludes = [] }) => ({
			path: folder.path,
			includes: includes && toGlobList(includes),
			excludes: Object.assign({}, ...excludes.map(({ pattern }) => toExcludes(pattern))) as ExcludeGlobs,
		})),
		includes: includePattern && toGlobList(includePattern),
		excludes: toExcludes(excludePattern ?? {}),
		ignoreGlobCase: ignoreGlobCase ?? false,
		useIgnoreFiles: !scope?.disregardIgnoreFiles,
		useGlobalIgnoreFiles: !scope?.disregardGlobalIgnoreFiles,
		useParentIgnoreFiles: !scope?.disregardParentIgnoreFiles,
		followSymlinks: !scope?.ignoreSymlinks,
		charsPerLine: previewOptions?.charsPerLine ?? PREVIEW_CHARS,
	};
}

const toGlobList = (expression: IExpression): string[] => Object.keys(expression).filter(glob => expression[glob] === true);
const toExcludes = (expression: IExpression): ExcludeGlobs => ({ ...expression });

/** Which files quick open covers. */
export const fileSearchScope = (settings: Settings): Omit<FileSearchQuery, 'folder' | 'pattern' | 'cacheKey'> => ({
	excludes: { ...settings.read('files.exclude'), ...settings.read('search.exclude') },
	useIgnoreFiles: settings.read('search.useIgnoreFiles'),
	useGlobalIgnoreFiles: settings.read('search.useGlobalIgnoreFiles'),
	useParentIgnoreFiles: settings.read('search.useParentIgnoreFiles'),
	followSymlinks: settings.read('search.followSymlinks'),
});
