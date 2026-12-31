import { MAX_FILE_PATTERN_LENGTH, MAX_SETTING_GLOBS, MAX_SETTING_GLOB_WILDCARDS } from '../../shared/limits.js';
import { NullLogService } from '../../upstream/editor.js';
import { getParseErrorMessage, parseJson, type ParseError } from '../../upstream/keybindings.js';
import {
	applyEdits,
	type ConfigurationModel,
	ConfigurationModelParser,
	createValidator,
	getInvalidTypeError,
	type IConfigurationPropertySchema,
	migrateThemeSettingsId,
	OVERRIDE_PROPERTY_REGEX,
	setProperty,
} from '../../upstream/settings.js';
import { COLOR_THEME, configurationRegistry, GLOB_SETTINGS } from './schema.js';

/** The content of a new file, the same as in VS Code. */
export const EMPTY_SETTINGS_FILE = '{\n}';

/** Whose settings these are. A project may come from a stranger, so it is allowed less. */
export type SettingsOwner = 'user' | 'project';

export interface ParsedSettings {
	readonly model: ConfigurationModel;
	/** Descriptions of the errors. Valid settings work despite them, and in place of invalid ones those from the lower layer. */
	readonly problems: readonly string[];
}

const DEFAULT_INDENT = '    ';
const PARSE_OPTIONS = { allowTrailingComma: true, allowEmptyContent: true };
type Values = Readonly<Record<string, unknown>>;

/** Reads `settings.json`. VS Code underlines errors in the JSON editor; here the `problems` list describes them. */
export function parseSettings(text: string, owner: SettingsOwner): ParsedSettings {
	const errors: ParseError[] = [],
		content: unknown = parseJson(text, errors, PARSE_OPTIONS) ?? {};
	const problems = errors.map(({ error, offset }) => `line ${text.slice(0, offset).split('\n').length}: ${getParseErrorMessage(error)}`);
	const parser = new ConfigurationModelParser(owner, new NullLogService());
	if (isObject(content)) {
		parser.parseRaw(keepValid(content, '', owner, problems), { skipRestricted: owner === 'project' });
	} else {
		problems.push('the file must contain an object');
	}
	return { model: parser.configurationModel, problems };
}

/** Changes one setting and leaves the file's comments and layout. `undefined` removes the entry. */
export function changeSetting(text: string, key: string, value: unknown): string {
	const errors: ParseError[] = [];
	parseJson(text, errors, PARSE_OPTIONS);
	if (errors.length) {
		throw new Error('Unable to write into settings.json. Please open the file to correct errors in it and try again.');
	}
	const source = text.trim() ? text : EMPTY_SETTINGS_FILE,
		eol = source.includes('\r\n') ? '\r\n' : '\n';
	const indent = /^[ \t]+(?=\S)/m.exec(source)?.[0] ?? DEFAULT_INDENT;
	return applyEdits(source, setProperty(source, [key], value, { tabSize: indent.length, insertSpaces: !indent.includes('\t'), eol }));
}

/** Settings may be nested (`"editor": { "tabSize": 2 }`) or concern a language (`"[python]": { … }`). */
function keepValid(values: Values, prefix: string, owner: SettingsOwner, problems: string[]): Values & Record<string, unknown> {
	const valid: Record<string, unknown> = {};
	for (const [name, original] of Object.entries(values)) {
		const key = prefix + name,
			value: unknown = key === COLOR_THEME && typeof original === 'string' ? migrateThemeSettingsId(original) : original,
			problem = findProblem(key, value, owner);
		if (problem) {
			problems.push(`'${key}': ${problem}`);
		} else if (isObject(value) && !schemaOf(key)) {
			valid[name] = keepValid(value, !prefix && OVERRIDE_PROPERTY_REGEX.test(key) ? '' : `${key}.`, owner, problems);
		} else {
			valid[name] = value;
		}
	}
	return valid;
}

const schemaOf = (key: string): IConfigurationPropertySchema | undefined => {
	const properties = configurationRegistry.getConfigurationProperties();
	// A language key may also be on the list, because the built-in extensions give default values for it.
	return Object.hasOwn(properties, key) && !OVERRIDE_PROPERTY_REGEX.test(key) ? properties[key] : undefined;
};

/** Does not judge settings that the program does not know: the file may be shared with VS Code. */
function findProblem(key: string, value: unknown, owner: SettingsOwner): string | undefined {
	const schema = schemaOf(key);
	if (!schema) {
		return undefined;
	}
	const problem = getInvalidTypeError(value, schema.type) ?? createValidator(schema)(value);
	if (problem) {
		return problem;
	}
	return GLOB_SETTINGS.has(key) ? findGlobProblem(value as Values, owner) : undefined;
}

function findGlobProblem(globs: Values, owner: SettingsOwner): string | undefined {
	const entries = Object.entries(globs);
	if (entries.length > MAX_SETTING_GLOBS) {
		return `too many patterns, at most ${MAX_SETTING_GLOBS} are supported`;
	}
	const isValid = ([glob, value]: [string, unknown]): boolean =>
		glob.length <= MAX_FILE_PATTERN_LENGTH &&
		(['boolean', 'string'].includes(typeof value) || (isObject(value) && isShortText(value['when'])));
	const invalid = entries.find(entry => !isValid(entry));
	if (invalid) {
		return `invalid value of the pattern '${invalid[0].slice(0, 100)}'`;
	}
	const slow = owner === 'project' ? entries.find(([glob]) => countWildcards(glob) > MAX_SETTING_GLOB_WILDCARDS) : undefined;
	return slow && `too many wildcards in the pattern '${slow[0].slice(0, 100)}'`;
}

/**
 * The largest number of asterisks in one part of a path, or the number of `**` parts. VS Code turns a pattern into a regular expression
 * whose time grows exponentially with their number: with five of them one long file name would stop the program for several dozen seconds.
 */
export function countWildcards(glob: string): number {
	let expanded = glob;
	for (let group = CHOICE.exec(expanded); group; group = CHOICE.exec(expanded)) {
		// From each brace group one option matches a path, so only the worst one counts.
		const worst = group[1]!.split(',').reduce((a, b) => (countStars(b) > countStars(a) ? b : a));
		// VS Code converts asterisks on both sides of a brace group separately, so they must not be joined into one.
		expanded = `${expanded.slice(0, group.index)}\0${worst}\0${expanded.slice(group.index + group[0].length)}`;
	}
	const segments = expanded.split('/'),
		names = segments.filter(segment => segment !== '**');
	return Math.max(segments.length - names.length, ...names.map(countStars));
}
const CHOICE = /\{([^{}]*)\}/;
const countStars = (text: string): number => text.match(/\*+/g)?.length ?? 0;

const isObject = (value: unknown): value is Values => typeof value === 'object' && value !== null && !Array.isArray(value);
const isShortText = (value: unknown): boolean => typeof value === 'string' && value.length <= MAX_FILE_PATTERN_LENGTH;
