import {
	getParseErrorMessage,
	KeybindingIO,
	KeybindingParser,
	parseJson,
	validateWhenClauses,
	type IUserKeybindingItem,
	type ParseError,
} from '../../upstream/keybindings.js';
import { resolveKeybinding } from '../workbench/keybindings.js';

/** The content of a new file, the same as in VS Code. */
export const EMPTY_KEYBINDINGS_FILE = '// Place your key bindings in this file to override the defaults\n[\n]';

export interface ParsedKeybindings {
	readonly items: readonly IUserKeybindingItem[];
	/** Descriptions of the errors. Valid entries work despite them, as in VS Code. */
	readonly problems: readonly string[];
}

/** Reads `keybindings.json`. VS Code underlines errors in the JSON editor; here the `problems` list describes them. */
export function parseKeybindings(text: string): ParsedKeybindings {
	const errors: ParseError[] = [],
		content: unknown = parseJson(text, errors, { allowTrailingComma: true, allowEmptyContent: true });
	const problems = errors.map(({ error, offset }) => `line ${text.slice(0, offset).split('\n').length}: ${getParseErrorMessage(error)}`);
	if (content === undefined) {
		return { items: [], problems };
	}
	if (!Array.isArray(content)) {
		return { items: [], problems: [...problems, 'the file must contain an array'] };
	}
	const entries = content.filter(isObject);
	return {
		items: entries.map(entry => KeybindingIO.readUserKeybindingItem(entry)),
		problems: [...problems, ...entries.flatMap(findProblems)],
	};
}

function isObject(value: unknown): value is object {
	return typeof value === 'object' && value !== null;
}

function findProblems(entry: { key?: unknown; when?: unknown }): string[] {
	const problems: string[] = [];
	if (typeof entry.key === 'string' && !isKnownKey(entry.key)) {
		problems.push(`unknown key '${entry.key}'`);
	}
	const whenError = typeof entry.when === 'string' ? findWhenError(entry.when) : undefined;
	if (whenError) {
		problems.push(`'when' of '${String(entry.key)}': ${whenError}`);
	}
	return problems;
}

function isKnownKey(key: string): boolean {
	const keybinding = KeybindingParser.parseKeybinding(key),
		chords = keybinding ? resolveKeybinding(keybinding).flatMap(resolved => resolved.getDispatchChords()) : [];
	return chords.length > 0 && !chords.includes(null);
}

/** A description of the first error in a `when` condition. */
export function findWhenError(when: string): string | undefined {
	const [errors] = validateWhenClauses([when]) as { readonly errorMessage: string }[][];
	return errors?.[0]?.errorMessage;
}
