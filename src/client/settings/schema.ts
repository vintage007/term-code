import {
	ConfigurationExtensions,
	ConfigurationScope,
	Registry,
	type IConfigurationPropertySchema,
	type IConfigurationRegistry,
	type IExpression,
} from '../../upstream/settings.js';

/** Kiedy program sam zapisuje zmiany. Wartości `files.autoSave` z VS Code. */
export type AutoSaveMode = 'off' | 'afterDelay' | 'onFocusChange' | 'onWindowChange';
const AUTO_SAVE_MODES: readonly AutoSaveMode[] = ['off', 'afterDelay', 'onFocusChange', 'onWindowChange'];

/** Ustawienia, które czyta nasz kod. Pozostałe `editor.*` czytają moduły VS Code. */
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

/** Nazwy, których nie pokazują eksplorator ani wyszukiwanie, i te, które dodatkowo pomija wyszukiwanie. */
const EXCLUDED_NAMES = ['.git', '.svn', '.hg', '.jj', '.sl', '.DS_Store', 'Thumbs.db'],
	SEARCH_EXCLUDED_NAMES = ['node_modules', 'bower_components', '*.code-search'];
/** Każdy terminal trzyma tyle wierszy w pamięci, a VS Code nie ma tu limitu. */
const MAX_SCROLLBACK_ROWS = 50_000;

/** Ustawienia, których wartością jest zbiór wzorców `glob`. */
export const GLOB_SETTINGS: ReadonlySet<string> = new Set(['files.exclude', 'search.exclude', 'files.associations']);
export const COLOR_THEME = 'workbench.colorTheme';
/** To ustawienie rejestruje VS Code. */
type FromVsCode = 'editor.multiCursorModifier';

const everywhere = (names: readonly string[]): IExpression => Object.fromEntries(names.map(name => [`**/${name}`, true]));
const flag = (isOn: boolean): IConfigurationPropertySchema => ({ type: 'boolean', default: isOn });
/** Może mieć inną wartość dla jednego języka, np. `"[markdown]": { … }`. */
const perLanguage = (schema: IConfigurationPropertySchema): IConfigurationPropertySchema => ({
	...schema,
	scope: ConfigurationScope.LANGUAGE_OVERRIDABLE,
});
/** Wyłącza pytanie o zgodę, więc działa tylko z pliku użytkownika. Otwarty projekt mógłby inaczej zgodzić się za niego. */
const userOnly = (schema: IConfigurationPropertySchema): IConfigurationPropertySchema => ({ ...schema, restricted: true });

/**
 * Obsługiwane ustawienia poza `editor.*`. Nazwy, wartości i zakresy są z VS Code, który opisuje je w warstwie wymagającej
 * przeglądarki. Opis dla użytkownika jest w `docs/settings.md`.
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

/** Nazwy motywów są znane dopiero po wczytaniu ich spisu. */
export function registerThemeSetting(themes: readonly string[], defaultTheme: string): void {
	if (!Object.hasOwn(configurationRegistry.getConfigurationProperties(), COLOR_THEME)) {
		configurationRegistry.registerConfiguration({
			id: 'termCodeThemes',
			type: 'object',
			properties: { [COLOR_THEME]: { type: 'string', enum: [...themes], default: defaultTheme } },
		});
	}
}
