/** The number of colors that the terminal can show. */
export type ColorMode = 'none' | '16' | '256' | 'truecolor';

const TRUECOLOR_PROGRAMS = new Set(['iTerm.app', 'WezTerm', 'ghostty', 'vscode']);

export function detectColorMode(env: NodeJS.ProcessEnv): ColorMode {
	if (env['NO_COLOR']) {
		return 'none';
	}
	const term = env['TERM'] ?? '';
	if (/^(truecolor|24bit)$/.test(env['COLORTERM'] ?? '') || term.endsWith('-direct')) {
		return 'truecolor';
	}
	// In tmux, tmux decides about the colors, not the program it runs in.
	if (!env['TMUX'] && TRUECOLOR_PROGRAMS.has(env['TERM_PROGRAM'] ?? '')) {
		return 'truecolor';
	}
	return term.includes('256') ? '256' : '16';
}

type Rgb = readonly [number, number, number];

/** The smallest contrast ratio at which WCAG considers larger text readable. */
const MIN_CONTRAST = 3;
const WHITE = '#ffffff',
	BLACK = '#000000';
const readable = new Map<string, string>();

/** The contrast ratio of two colors according to WCAG, from 1 to 21. */
export function contrast(a: string, b: string): number {
	const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
	return (high + 0.05) / (low + 0.05);
}

function luminance(hex: string): number {
	const [r, g, b] = parse(hex).map(value => {
		const part = value / 255;
		return part <= 0.03928 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
	}) as unknown as Rgb;
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** The text color, or white or black when it cannot be seen on this background. */
export function readableOn(background: string, text: string): string {
	const key = text + background;
	let color = readable.get(key);
	if (color === undefined) {
		const best = contrast(WHITE, background) > contrast(BLACK, background) ? WHITE : BLACK;
		readable.set(key, (color = contrast(text, background) < MIN_CONTRAST ? best : text));
	}
	return color;
}

const parse = (hex: string): Rgb => [1, 3, 5].map(i => Number.parseInt(hex.slice(i, i + 2), 16)) as unknown as Rgb;

/** The standard xterm palette. */
const BASIC: readonly Rgb[] = [
	[0, 0, 0],
	[205, 0, 0],
	[0, 205, 0],
	[205, 205, 0],
	[0, 0, 238],
	[205, 0, 205],
	[0, 205, 205],
	[229, 229, 229],
	[127, 127, 127],
	[255, 0, 0],
	[0, 255, 0],
	[255, 255, 0],
	[92, 92, 255],
	[255, 0, 255],
	[0, 255, 255],
	[255, 255, 255],
];
const CUBE = [0, 95, 135, 175, 215, 255];
const distance = (a: Rgb, b: Rgb): number => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
const nearest = (value: number, levels: readonly number[]): number =>
	levels.reduce((best, level, i) => (Math.abs(level - value) < Math.abs(levels[best]! - value) ? i : best), 0);

function to256(color: Rgb): number {
	const [r, g, b] = color.map(v => nearest(v, CUBE)) as unknown as Rgb;
	const gray = Math.min(23, Math.max(0, Math.round(((color[0] + color[1] + color[2]) / 3 - 8) / 10)));
	const grayLevel = 8 + gray * 10;
	const cubeColor: Rgb = [CUBE[r]!, CUBE[g]!, CUBE[b]!];
	return distance(color, [grayLevel, grayLevel, grayLevel]) < distance(color, cubeColor) ? 232 + gray : 16 + 36 * r + 6 * g + b;
}

function to16(color: Rgb): number {
	return BASIC.reduce((best, candidate, i) => (distance(candidate, color) < distance(BASIC[best]!, color) ? i : best), 0);
}

const cache = new Map<string, string>();

/** The SGR code of the color `#rrggbb`; empty when the terminal should work without colors. */
export function colorCode(hex: string, layer: 'fg' | 'bg', mode: ColorMode): string {
	const key = `${mode}${layer}${hex}`;
	let code = cache.get(key);
	if (code === undefined) {
		cache.set(key, (code = encode(parse(hex), layer, mode)));
	}
	return code;
}

function encode(color: Rgb, layer: 'fg' | 'bg', mode: ColorMode): string {
	const base = layer === 'fg' ? 38 : 48;
	switch (mode) {
		case 'none':
			return '';
		case 'truecolor':
			return `${base};2;${color.join(';')}`;
		case '256':
			return `${base};5;${to256(color)}`;
		case '16': {
			const index = to16(color);
			return String((layer === 'fg' ? 30 : 40) + (index < 8 ? index : index - 8 + 60));
		}
	}
}
