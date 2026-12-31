/** Separate from `commands.ts`: the find controller imports our window through a replacement, which would create a circular dependency. */
export {
	CONTEXT_FIND_INPUT_FOCUSED,
	CONTEXT_FIND_WIDGET_FOCUSED,
	CONTEXT_REPLACE_INPUT_FOCUSED,
	MATCHES_LIMIT,
} from 'vs/editor/contrib/find/browser/findModel.js';
export type { FindReplaceState } from 'vs/editor/contrib/find/browser/findState.js';
