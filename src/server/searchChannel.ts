import * as path from 'node:path';
import { MAX_FILE_PATTERN_LENGTH, MAX_PREVIEW_CHARS, MAX_SEARCH_GLOBS, MAX_TEXT_PATTERN_LENGTH } from '../shared/limits.js';
import type { ExcludeGlobs, FileSearchQuery, SearchScope, TextSearchEvent, TextSearchFolder, TextSearchQuery } from '../shared/protocol.js';
import { CancellationToken, type Event, type IServerChannel } from '../upstream/search.js';
import { FileSearch } from './fileSearch.js';
import { searchText } from './textSearch.js';

/** Klucze tworzy VS Code, np. `id#1`. */
const CACHE_KEY = /^[\w#-]{1,64}$/;

/** Sprawdza zapytania klienta i przekazuje je do wyszukiwania. */
export class SearchChannel implements IServerChannel<unknown> {
	private readonly files = new FileSearch();

	async call<T>(_context: unknown, command: string, argument?: unknown, token = CancellationToken.None): Promise<T> {
		switch (command) {
			case 'files':
				return (await this.files.search(parseFileQuery(argument), token)) as T;
			case 'forgetFiles':
				return (await this.files.forget(parseCacheKey(argument))) as T;
			default:
				throw new Error(`Nieznane polecenie ${command}`);
		}
	}

	/** Protokół nie przekazuje klientowi wyjątku z tej metody, dlatego odmowa też jest zdarzeniem. */
	listen<T>(_context: unknown, event: string, argument?: unknown): Event<T> {
		try {
			if (event !== 'text') {
				throw new Error(`Nieznane zdarzenie ${event}`);
			}
			return searchText(parseTextQuery(argument)) as Event<T>;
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
		throw new Error('Niepoprawne zapytanie o pliki');
	}
	return { folder, pattern, cacheKey: parseCacheKey(cacheKey), excludes, ...parseScope(scope) };
}

function parseScope(scope: Partial<Record<keyof SearchScope, unknown>>): SearchScope {
	const { useIgnoreFiles, useGlobalIgnoreFiles, useParentIgnoreFiles, followSymlinks } = scope;
	if (!areFlags(useIgnoreFiles, useGlobalIgnoreFiles, useParentIgnoreFiles, followSymlinks)) {
		throw new Error('Niepoprawny zakres wyszukiwania');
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
		throw new Error('Niepoprawny klucz listy plików');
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
		throw new Error('Niepoprawne zapytanie o tekst');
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
		throw new Error('Niepoprawny katalog wyszukiwania');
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
