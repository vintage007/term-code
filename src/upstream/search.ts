export { CancellationToken, CancellationTokenSource } from 'vs/base/common/cancellation.js';
export { Emitter, Event } from 'vs/base/common/event.js';
export { URI } from 'vs/base/common/uri.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export {
	deserializeSearchError,
	QueryType,
	type IFileQuery,
	type IProgressMessage,
	type IRawFileMatch,
	type ISearchEngineSuccess,
	type ISerializedFileMatch,
	type ITextQuery,
	type ITextSearchMatch,
} from 'vs/workbench/services/search/common/search.js';
export { Engine as FileSearchEngine } from 'vs/workbench/services/search/node/fileSearch.js';
export { SearchService } from 'vs/workbench/services/search/node/rawSearchService.js';
export { TextSearchEngineAdapter } from 'vs/workbench/services/search/node/textSearchAdapter.js';
