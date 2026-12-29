import { isFullWidthCharacter } from '../../upstream/text.js';

export interface Grapheme {
	readonly text: string;
	readonly width: 0 | 1 | 2;
}

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const PLAIN_ASCII = /^[\x20-\x7e]*$/;
const CONTROL = /[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g;
const CONTROL_PICTURES = 0x2400,
	DELETE_PICTURE = '\u2421',
	REPLACEMENT = '\ufffd';

/**
 * Zamienia znaki sterujące na widoczne symbole. Bez tego nazwa pliku lub jego treść mogłaby przejąć terminal
 * albo, przez znaki zmiany kierunku pisma, pokazać coś innego, niż zawiera.
 */
export function sanitize(text: string): string {
	return text.replace(CONTROL, c => {
		const code = c.charCodeAt(0);
		if (code < 0x20) {
			return String.fromCharCode(CONTROL_PICTURES + code);
		}
		return code === 0x7f ? DELETE_PICTURE : REPLACEMENT;
	});
}

function widthOf(text: string): 0 | 1 | 2 {
	// `isEmojiImprecise` z VS Code uznaje za szerokie także ⚠ i ⚙, które w terminalu zajmują jedną komórkę.
	if (text.includes('\ufe0f') || isFullWidthCharacter(text.codePointAt(0)!) || /^\p{Emoji_Presentation}/u.test(text)) {
		return 2;
	}
	return /^[\p{M}\u200b-\u200d\ufeff]/u.test(text) ? 0 : 1;
}

export function graphemes(text: string): Grapheme[] {
	if (PLAIN_ASCII.test(text)) {
		return Array.from(text, c => ({ text: c, width: 1 }));
	}
	return Array.from(segmenter.segment(text), ({ segment }) => ({ text: segment, width: widthOf(segment) }));
}

export function cellWidth(text: string): number {
	return PLAIN_ASCII.test(text) ? text.length : graphemes(text).reduce((sum, g) => sum + g.width, 0);
}

/** Najdłuższy początek tekstu mieszczący się w `width` komórkach. */
export function truncate(text: string, width: number): string {
	if (PLAIN_ASCII.test(text)) {
		return text.slice(0, Math.max(0, width));
	}
	let used = 0,
		out = '';
	for (const g of graphemes(text)) {
		if (used + g.width > width) {
			break;
		}
		out += g.text;
		used += g.width;
	}
	return out;
}

/** Skraca tekst z wielokropkiem, żeby było widać, że coś ucięto. */
export function ellipsize(text: string, width: number): string {
	return cellWidth(text) <= width ? text : width <= 0 ? '' : `${truncate(text, width - 1)}…`;
}
