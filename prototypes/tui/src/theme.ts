import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse } from 'vs/base/common/json.js';
import type { IRawTheme } from 'vscode-textmate';

interface ThemeFile { include?: string; colors?: Record<string, string>; tokenColors?: IRawTheme['settings'] }

export interface Theme { color(id: string, over?: string): string; readonly tokens: IRawTheme }

function load(file: string): { colors: Record<string, string>; tokenColors: IRawTheme['settings'][number][] } {
	const raw = parse(fs.readFileSync(file, 'utf8')) as ThemeFile;
	const base = raw.include ? load(path.join(path.dirname(file), raw.include)) : { colors: {}, tokenColors: [] };
	return { colors: { ...base.colors, ...raw.colors }, tokenColors: [...base.tokenColors, ...(raw.tokenColors ?? [])] };
}

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);

/** The terminal has no transparency, so we blend a color with an alpha channel with the background. */
function blend(color: string, over: string): string {
	if (color.length !== 9) { return color.toLowerCase(); }
	const alpha = channel(color, 3) / 255;
	return '#' + [0, 1, 2].map(i => Math.round(channel(color, i) * alpha + channel(over, i) * (1 - alpha)).toString(16).padStart(2, '0')).join('');
}

export function loadTheme(file: string): Theme {
	const { colors, tokenColors } = load(file);
	const get = (id: string) => colors[id] ?? (id.endsWith('ackground') ? '#121314' : '#bbbebf');
	return {
		color: (id, over = 'editor.background') => blend(get(id), get(over)),
		tokens: { settings: [{ settings: { foreground: get('editor.foreground'), background: get('editor.background') } }, ...tokenColors] },
	};
}
