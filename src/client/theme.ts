import * as fs from 'node:fs/promises';
import { URI, type Color } from '../upstream/editor.js';
import {
	ColorThemeData,
	ThemeTypeSelector,
	type ExtensionData,
	type IExtensionResourceLoaderService,
	type IThemeExtensionPoint,
} from '../upstream/theme.js';
import { assetPath } from './assets.js';

const DARK_2026 = { id: 'Dark 2026', label: 'Dark 2026', uiTheme: ThemeTypeSelector.VS_DARK, path: './themes/2026-dark.json' };
const BUILTIN: ExtensionData = {
	extensionId: 'vscode.theme-defaults',
	extensionPublisher: 'vscode',
	extensionName: 'theme-defaults',
	extensionIsBuiltin: true,
};
const UNKNOWN_COLOR = '#808080';

/** Motyw VS Code. Terminal nie ma przezroczystości, więc kolory z kanałem alfa są mieszane z tłem. */
export class Theme {
	private readonly cache = new Map<string, string>();

	private constructor(readonly data: ColorThemeData) {}

	static async load(): Promise<Theme> {
		const data = ColorThemeData.fromExtensionTheme(
			DARK_2026 as IThemeExtensionPoint,
			URI.file(assetPath('themes/2026-dark.json')),
			BUILTIN,
		);
		await data.ensureLoaded({ readExtensionResource: uri => fs.readFile(uri.fsPath, 'utf8') } as IExtensionResourceLoaderService);
		return new Theme(data);
	}

	color(id: string, over = 'editor.background'): string {
		const key = `${id}|${over}`;
		let hex = this.cache.get(key);
		if (!hex) {
			const color = this.data.getColor(id),
				background = this.data.getColor(over);
			this.cache.set(key, (hex = color ? toHex(background && !color.isOpaque() ? color.makeOpaque(background) : color) : UNKNOWN_COLOR));
		}
		return hex;
	}
}

export function toHex({ rgba: { r, g, b } }: Color): string {
	return `#${[r, g, b].map(value => value.toString(16).padStart(2, '0')).join('')}`;
}
