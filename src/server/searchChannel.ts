import * as path from 'node:path';
import { MAX_FILE_PATTERN_LENGTH, MAX_PREVIEW_CHARS, MAX_SEARCH_GLOBS, MAX_TEXT_PATTERN_LENGTH } from '../shared/limits.js';
import type { ExcludeGlobs, FileSearchQuery, SearchScope, TextSearchEvent, TextSearchFolder, TextSearchQuery } from '../shared/protocol.js';
import type { ILogService } from '../upstream/log.js';
import { CancellationToken, type Event, type IServerChannel } from '../upstream/search.js';
import { FileSearch } from './fileSearch.js';
import { searchText } from './textSearch.js';

/** VS Code creates the keys, e.g. `id#1`. */
const CACHE_KEY = /^[\w#-]{1,64}$/;

/** Checks the client's queries and passes them on to search. */
export class SearchChannel implements IServerChannel<unknown> {
	private readonly files = new FileSearch();

	constructor(private readonly log: ILogService) {}

	async call<T>(_context: unknown, command: string, argument?: unknown, token = CancellationToken.None): Promise<T> {
		switch (command) {
			case 'files':
				return (await this.files.search(parseFileQuery(argument), token)) as T;
			case 'forgetFiles':
				return (await this.files.forget(parseCacheKey(argument))) as T;
			default:
				throw new Error(`Unknown command ${command}`);
		}
	}

	/** The protocol does not pass an exception from this method on to the client, so a refusal is also an event. */
	listen<T>(_context: unknown, event: string, argument?: unknown): Event<T> {
		try {
			if (event !== 'text') {
				throw new Error(`Unknown event ${event}`);
			}
			return searchText(parseTextQuery(argument), this.log) as Event<T>;
		} catch (error) {
			return rejected(error.message);
		}
	}
}

const rejected =
	<T>(message: string): Event<T> =>
	(listener, thisArgument) => {
		const failure: TextSearchEvent = { type: 'error', message };
		listener.call(thisArgument, failure as T);
		return { dispose: () => undefined };
	};

function parseFileQuery(argument: unknown): FileSearchQuery {
	const { folder, pattern, cacheKey, excludes, ...scope } = (argument ?? {}) as Partial<Record<keyof FileSearchQuery, unknown>>;
	if (!isFolder(folder) || !isText(pattern, MAX_FILE_PATTERN_LENGTH) || !areExcludes(excludes)) {
		throw new Error('Invalid file query');
	}
	return { folder, pattern, cacheKey: parseCacheKey(cacheKey), excludes, ...parseScope(scope) };
}

function parseScope(scope: Partial<Record<keyof SearchScope, unknown>>): SearchScope {
	const { useIgnoreFiles, useGlobalIgnoreFiles, useParentIgnoreFiles, followSymlinks } = scope;
	if (!areFlags(useIgnoreFiles, useGlobalIgnoreFiles, useParentIgnoreFiles, followSymlinks)) {
		throw new Error('Invalid search scope');
	}
	return {
		useIgnoreFiles: useIgnoreFiles === true,
		useGlobalIgnoreFiles: useGlobalIgnoreFiles === true,
		useParentIgnoreFiles: useParentIgnoreFiles === true,
		followSymlinks: followSymlinks === true,
	};
}

function parseCacheKey(value: unknown): string {
	if (typeof value !== 'string' || !CACHE_KEY.test(value)) {
		throw new Error('Invalid key of a file list');
	}
	return value;
}

function parseTextQuery(argument: unknown): TextSearchQuery {
	const query = (argument ?? {}) as Partial<Record<keyof TextSearchQuery, unknown>>;
	const { pattern, isRegExp, isCaseSensitive, isWordMatch, isMultiline, ignoreGlobCase } = query,
		{ folders, includes, excludes, charsPerLine } = query;
	if (
		!isText(pattern, MAX_TEXT_PATTERN_LENGTH) ||
		!pattern ||
		!areFlags(isRegExp, isCaseSensitive, isWordMatch, isMultiline, ignoreGlobCase) ||
		!Array.isArray(folders) ||
		folders.length > MAX_SEARCH_GLOBS ||
		!(includes === undefined || areGlobs(includes)) ||
		!areExcludes(excludes) ||
		!Number.isInteger(charsPerLine) ||
		!(Number(charsPerLine) > 0 && Number(charsPerLine) <= MAX_PREVIEW_CHARS)
	) {
		throw new Error('Invalid text query');
	}
	return {
		pattern,
		isRegExp: isRegExp === true,
		isCaseSensitive: isCaseSensitive === true,
		isWordMatch: isWordMatch === true,
		isMultiline: isMultiline === true,
		folders: folders.map(parseTextFolder),
		includes,
		excludes,
		ignoreGlobCase: ignoreGlobCase === true,
		...parseScope(query),
		charsPerLine: Number(charsPerLine),
	};
}

function parseTextFolder(value: unknown): TextSearchFolder {
	const { path: folder, includes, excludes } = (value ?? {}) as Partial<Record<keyof TextSearchFolder, unknown>>;
	if (!isFolder(folder) || !(includes === undefined || areGlobs(includes)) || !areExcludes(excludes)) {
		throw new Error('Invalid search folder');
	}
	return { path: folder, includes, excludes };
}

const isText = (value: unknown, maxLength: number): value is string => typeof value === 'string' && value.length <= maxLength;
const isFolder = (value: unknown): value is string => typeof value === 'string' && path.isAbsolute(value) && !value.includes('\0');
const areGlobs = (value: unknown): value is string[] =>
	Array.isArray(value) && value.length <= MAX_SEARCH_GLOBS && value.every(glob => isText(glob, MAX_FILE_PATTERN_LENGTH));
const areExcludes = (value: unknown): value is ExcludeGlobs =>
	typeof value === 'object' &&
	value !== null &&
	!Array.isArray(value) &&
	areGlobs(Object.keys(value)) &&
	Object.values(value).every(
		(condition: unknown) =>
			typeof condition === 'boolean' ||
			(typeof condition === 'object' && condition !== null && 'when' in condition && isText(condition.when, MAX_FILE_PATTERN_LENGTH)),
	);
const areFlags = (...values: unknown[]): boolean => values.every(value => typeof value === 'boolean');
