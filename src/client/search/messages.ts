/** Texts of the search view, the same as in VS Code. */

const amount = (count: number, name: string): string => `${count} ${name}${count === 1 ? '' : 's'}`;

export const SEARCHING = 'Searching...';
export const CANCELED = 'Search was canceled before any results could be found';
export const LIMIT_HIT =
	'The result set only contains a subset of all matches. Be more specific in your search to narrow down the results.';
export const MORE_TO_REPLACE = 'The search results were incomplete, so there may be more matches. Search again to find them.';
export const NO_FOLDER = 'You have not opened or specified a folder. Only open files are currently searched.';
export const REPLACE_DETAIL = 'All changed files are saved. Undo works only in files that are open in an editor.';

export const resultCount = (matches: number, files: number): string => `${amount(matches, 'result')} in ${amount(files, 'file')}`;

export function noResults(includes: string, excludes: string): string {
	if (includes || excludes) {
		return `No results found${includes && ` in '${includes}'`}${excludes && ` excluding '${excludes}'`}`;
	}
	return 'No results found. Review your configured exclusions and check your gitignore files';
}

const occurrences = (matches: number, files: number, text: string): string =>
	`${amount(matches, 'occurrence')} across ${amount(files, 'file')}${text && ` with '${text}'`}`;
export const replaceQuestion = (matches: number, files: number, text: string): string => `Replace ${occurrences(matches, files, text)}?`;
export const replaced = (matches: number, files: number, text: string): string => `Replaced ${occurrences(matches, files, text)}.`;
export const replacing = (done: number, files: number): string => `Replacing... ${done} of ${amount(files, 'file')}`;
export const skipped = (matches: number): string =>
	`${amount(matches, 'occurrence')} not replaced, because the text no longer matches the search results`;
