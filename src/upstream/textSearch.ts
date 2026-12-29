/** Kliencka część wyszukiwania w projekcie. Serwerowa jest w `search.ts`. */
export { CancellationTokenSource, type CancellationToken } from 'vs/base/common/cancellation.js';
export { comparePaths } from 'vs/base/common/comparers.js';
export { CancellationError, isCancellationError } from 'vs/base/common/errors.js';
export type { IExpression } from 'vs/base/common/glob.js';
export { escapeRegExpCharacters, lcut } from 'vs/base/common/strings.js';
export { USUAL_WORD_SEPARATORS } from 'vs/editor/common/core/wordHelper.js';
export { ModelDecorationOptions } from 'vs/editor/common/model/textModel.js';
export { UriIdentityService } from 'vs/platform/uriIdentity/common/uriIdentityService.js';
export { toWorkspaceFolder, WorkbenchState, type IWorkspaceContextService } from 'vs/platform/workspace/common/workspace.js';
export { SearchStateKey, SearchUIState } from 'vs/workbench/contrib/search/common/search.js';
export { SearchContext } from 'vs/workbench/contrib/search/common/constants.js';
export type { IEditorGroupsService } from 'vs/workbench/services/editor/common/editorGroupsService.js';
export type { IEditorService } from 'vs/workbench/services/editor/common/editorService.js';
export type { IExtensionService } from 'vs/workbench/services/extensions/common/extensions.js';
export type { IPathService } from 'vs/workbench/services/path/common/pathService.js';
export { QueryBuilder } from 'vs/workbench/services/search/common/queryBuilder.js';
export { ReplacePattern } from 'vs/workbench/services/search/common/replace.js';
export {
	isFileMatch,
	resultIsMatch,
	SearchProviderType,
	type IFileMatch,
	type ISearchComplete,
	type ISearchConfiguration,
	type ISearchResultProvider,
	type ITextQuery,
	type ITextSearchResult,
} from 'vs/workbench/services/search/common/search.js';
export { editorMatchesToTextSearchResults } from 'vs/workbench/services/search/common/searchHelpers.js';
export { SearchService } from 'vs/workbench/services/search/common/searchService.js';
export { TextSearchCompleteMessageType } from 'vs/workbench/services/search/common/searchExtTypes.js';
