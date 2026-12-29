export { CancellationToken } from 'vs/base/common/cancellation.js';
export { URI } from 'vs/base/common/uri.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export {
	QueryType,
	type IFileQuery,
	type IProgressMessage,
	type IRawFileMatch,
	type ISearchEngineSuccess,
} from 'vs/workbench/services/search/common/search.js';
export { Engine as FileSearchEngine } from 'vs/workbench/services/search/node/fileSearch.js';
export { SearchService } from 'vs/workbench/services/search/node/rawSearchService.js';
