import * as fs from 'node:fs/promises';
import { Emitter, URI, type Color } from '../upstream/editor.js';
import {
	ColorThemeData,
	isHighContrast,
	type ExtensionData,
	type IExtensionResourceLoaderService,
	type IThemeExtensionPoint,
} from '../upstream/theme.js';
import { assetPath } from './assets.js';

export const DEFAULT_THEME = 'Dark 2026';
const BUILTIN: ExtensionData = {
	extensionId: 'vscode.theme-defaults',
	extensionPublisher: 'vscode',
	extensionName: 'theme-defaults',
	extensionIsBuiltin: true,
};
const SELECTION = 'list.activeSelectionBackground',
	SELECTED_TEXT = 'list.activeSelectionForeground';
/** Themes do not give all colors. VS Code then paints no background, and text inherits its color, but a selection must be visible. */
const SUBSTITUTES: Readonly<Record<string, string>> = {
	'terminal.background': 'panel.background',
	'list.focusBackground': SELECTION,
	'list.inactiveSelectionBackground': SELECTION,
	'list.dropBackground': SELECTION,
	'quickInputList.focusBackground': SELECTION,
	'quickInputList.focusForeground': SELECTED_TEXT,
	'menu.selectionBackground': SELECTION,
	'menu.selectionForeground': SELECTED_TEXT,
	'menubar.selectionBackground': SELECTION,
};
/** High contrast themes surround a selection with a border. A terminal cell has no room for one, so the background has its color. */
const HIGH_CONTRAST: Readonly<Record<string, string>> = {
	'list.focusBackground': 'contrastActiveBorder',
	'list.inactiveSelectionBackground': 'contrastBorder',
	'list.dropBackground': 'contrastActiveBorder',
	'quickInputList.focusBackground': 'contrastActiveBorder',
	'menu.selectionBackground': 'contrastActiveBorder',
	'menubar.selectionBackground': 'contrastActiveBorder',
	'tab.activeBorderTop': 'contrastActiveBorder',
};
const isTextColor = (id: string): boolean => /foreground$/i.test(id);

/** A built-in theme. `id` is the value of the `workbench.colorTheme` setting, and `label` the name on the list. */
export type ThemeEntry = Readonly<Required<Pick<IThemeExtensionPoint, 'id' | 'label' | 'uiTheme' | 'path'>>>;

/** A VS Code theme. The terminal has no transparency, so colors with an alpha channel are blended with the background. */
export class Theme {
	private readonly cache = new Map<string, string>();
	private readonly loaded = new Map<string, Promise<ColorThemeData>>();
	private readonly didChange = new Emitter<void>();
	readonly onDidChange = this.didChange.event;
	/** The theme requested last. An earlier one may still have been loading. */
	private requested = DEFAULT_THEME;

	private constructor(
		readonly entries: readonly ThemeEntry[],
		private current: ColorThemeData,
	) {}

	static async load(): Promise<Theme> {
		const entries: ThemeEntry[] = JSON.parse(await fs.readFile(assetPath('themes/themes.json'), 'utf8'));
		return new Theme(entries, await loadTheme(entries.find(({ id }) => id === DEFAULT_THEME)!));
	}

	get data(): ColorThemeData {
		return this.current;
	}

	/** Changes the colors of the whole window. An unknown theme changes nothing. */
	async use(id: string): Promise<void> {
		const entry = this.entries.find(candidate => candidate.id === id);
		if (!entry || id === this.requested) {
			return;
		}
		this.requested = id;
		const loading = this.loaded.get(id) ?? loadTheme(entry);
		this.loaded.set(id, loading);
		const data = await loading;
		if (this.requested === id) {
			this.current = data;
			this.cache.clear();
			this.didChange.fire();
		}
	}

	color(id: string, over = 'editor.background'): string {
		const key = `${id}|${over}`;
		let hex = this.cache.get(key);
		if (hex === undefined) {
			const background = this.find(over) ?? this.data.getColor('editor.background')!,
				color = this.find(id) ?? (isTextColor(id) ? this.data.getColor('foreground')! : background);
			this.cache.set(key, (hex = toHex(color.isOpaque() ? color : color.makeOpaque(background))));
		}
		return hex;
	}

	private find(id: string): Color | undefined {
		const frame = isHighContrast(this.data.type) ? HIGH_CONTRAST[id] : undefined,
			substitute = SUBSTITUTES[id];
		return (
			(frame === undefined ? undefined : this.data.getColor(frame)) ??
			this.data.getColor(id) ??
			(substitute === undefined ? undefined : this.data.getColor(substitute))
		);
	}
}

async function loadTheme(entry: ThemeEntry): Promise<ColorThemeData> {
	const data = ColorThemeData.fromExtensionTheme(entry as IThemeExtensionPoint, URI.file(assetPath('themes', entry.path)), BUILTIN);
	await data.ensureLoaded({ readExtensionResource: uri => fs.readFile(uri.fsPath, 'utf8') } as IExtensionResourceLoaderService);
	return data;
}

export function toHex({ rgba: { r, g, b } }: Color): string {
	return `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`;
}
