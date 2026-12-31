import {
	ConfigurationExtensions,
	ConfigurationScope,
	Registry,
	type IConfigurationPropertySchema,
	type IConfigurationRegistry,
	type IExpression,
} from '../../upstream/settings.js';

/** When the program saves changes by itself. The `files.autoSave` values from VS Code. */
export type AutoSaveMode = 'off' | 'afterDelay' | 'onFocusChange' | 'onWindowChange';
const AUTO_SAVE_MODES: readonly AutoSaveMode[] = ['off', 'afterDelay', 'onFocusChange', 'onWindowChange'];

/** Settings that our code reads. VS Code modules read the other `editor.*` ones. */
export interface SettingValues {
	readonly 'editor.multiCursorModifier': 'alt' | 'ctrlCmd';
	readonly 'files.exclude': IExpression;
	readonly 'files.associations': Readonly<Record<string, unknown>>;
	readonly 'files.eol': '\n' | '\r\n' | 'auto';
	readonly 'files.trimTrailingWhitespace': boolean;
	readonly 'files.trimTrailingWhitespaceInRegexAndStrings': boolean;
	readonly 'files.insertFinalNewline': boolean;
	readonly 'files.trimFinalNewlines': boolean;
	readonly 'files.autoSave': AutoSaveMode;
	readonly 'files.autoSaveDelay': number;
	readonly 'search.exclude': IExpression;
	readonly 'search.useIgnoreFiles': boolean;
	readonly 'search.useGlobalIgnoreFiles': boolean;
	readonly 'search.useParentIgnoreFiles': boolean;
	readonly 'search.followSymlinks': boolean;
	readonly 'search.smartCase': boolean;
	readonly 'terminal.integrated.scrollback': number;
	readonly 'explorer.confirmDragAndDrop': boolean;
	readonly 'git.confirmSync': boolean;
	readonly 'workbench.colorTheme': string;
}

/** Names that neither the Explorer nor search shows, and those that search additionally skips. */
const EXCLUDED_NAMES = ['.git', '.svn', '.hg', '.jj', '.sl', '.DS_Store', 'Thumbs.db'],
	SEARCH_EXCLUDED_NAMES = ['node_modules', 'bower_components', '*.code-search'];
/** Every terminal keeps this many lines in memory, and VS Code has no limit here. */
const MAX_SCROLLBACK_ROWS = 50_000;

/** Settings whose value is a set of `glob` patterns. */
export const GLOB_SETTINGS: ReadonlySet<string> = new Set(['files.exclude', 'search.exclude', 'files.associations']);
export const COLOR_THEME = 'workbench.colorTheme';
/** VS Code registers this setting. */
type FromVsCode = 'editor.multiCursorModifier';

const everywhere = (names: readonly string[]): IExpression => Object.fromEntries(names.map(name => [`**/${name}`, true]));
const flag = (isOn: boolean): IConfigurationPropertySchema => ({ type: 'boolean', default: isOn });
/** May have a different value for one language, e.g. `"[markdown]": { … }`. */
const perLanguage = (schema: IConfigurationPropertySchema): IConfigurationPropertySchema => ({
	...schema,
	scope: ConfigurationScope.LANGUAGE_OVERRIDABLE,
});
/** Turns off a confirmation question, so it works only from the user's file. Otherwise an open project could agree on the user's behalf. */
const userOnly = (schema: IConfigurationPropertySchema): IConfigurationPropertySchema => ({ ...schema, restricted: true });

/**
 * The supported settings other than `editor.*`. Names, values and ranges are from VS Code, which describes them in a layer that needs a
 * browser. The description for the user is in `docs/settings.md`.
 */
const PROPERTIES: Readonly<Record<Exclude<keyof SettingValues, FromVsCode | typeof COLOR_THEME>, IConfigurationPropertySchema>> = {
	'files.exclude': { type: 'object', default: everywhere(EXCLUDED_NAMES) },
	'files.associations': { type: 'object', default: {} },
	'files.eol': perLanguage({ type: 'string', enum: ['\n', '\r\n', 'auto'], default: 'auto' }),
	'files.trimTrailingWhitespace': perLanguage(flag(false)),
	'files.trimTrailingWhitespaceInRegexAndStrings': perLanguage(flag(true)),
	'files.insertFinalNewline': perLanguage(flag(false)),
	'files.trimFinalNewlines': perLanguage(flag(false)),
	'files.autoSave': perLanguage({ type: 'string', enum: [...AUTO_SAVE_MODES], default: 'off' }),
	'files.autoSaveDelay': perLanguage({ type: 'number', minimum: 0, default: 1000 }),
	'search.exclude': { type: 'object', default: everywhere(SEARCH_EXCLUDED_NAMES) },
	'search.useIgnoreFiles': flag(true),
	'search.useGlobalIgnoreFiles': flag(false),
	'search.useParentIgnoreFiles': flag(false),
	'search.followSymlinks': flag(true),
	'search.smartCase': flag(false),
	'terminal.integrated.scrollback': { type: 'number', minimum: 0, maximum: MAX_SCROLLBACK_ROWS, default: 1000 },
	'explorer.confirmDragAndDrop': userOnly(flag(true)),
	'git.confirmSync': userOnly(flag(true)),
};

export const configurationRegistry = Registry.as<IConfigurationRegistry>(ConfigurationExtensions.Configuration);

configurationRegistry.registerConfiguration({ id: 'termCode', type: 'object', properties: { ...PROPERTIES } });

/** The names of themes are known only after their list is loaded. */
export function registerThemeSetting(themes: readonly string[], defaultTheme: string): void {
	if (!Object.hasOwn(configurationRegistry.getConfigurationProperties(), COLOR_THEME)) {
		configurationRegistry.registerConfiguration({
			id: 'termCodeThemes',
			type: 'object',
			properties: { [COLOR_THEME]: { type: 'string', enum: [...themes], default: defaultTheme } },
		});
	}
}
