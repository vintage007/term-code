import { isFullWidthCharacter } from 'vs/base/common/strings.js';

export interface Grapheme { readonly text: string; readonly width: number }

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const PLAIN_ASCII = /^[\x20-\x7e]*$/;
const CONTROL_PICTURES = 0x2400;

/** Znaki sterujące z plików i nazw zamienia na widoczne symbole, żeby nie wykonał ich terminal. */
export function sanitize(text: string): string {
	return text.replace(/[\x00-\x1f\x7f-\x9f]/g, c => {
		const code = c.charCodeAt(0);
		if (code < 0x20) { return String.fromCharCode(CONTROL_PICTURES + code); }
		return code === 0x7f ? '\u2421' : '\ufffd';
	});
}

function graphemeWidth(text: string): number {
	const code = text.codePointAt(0)!;
	// `isEmojiImprecise` z VS Code uznaje za szerokie także ⚠ i ⚙, które w terminalu zajmują jedną komórkę.
	if (text.includes('\ufe0f') || isFullWidthCharacter(code) || /^\p{Emoji_Presentation}/u.test(text)) { return 2; }
	return /^\p{M}|^\u200b/u.test(text) ? 0 : 1;
}

export function graphemes(text: string): Grapheme[] {
	if (PLAIN_ASCII.test(text)) { return Array.from(text, c => ({ text: c, width: 1 })); }
	return Array.from(segmenter.segment(text), s => ({ text: s.segment, width: graphemeWidth(s.segment) }));
}

export function cellWidth(text: string): number {
	return PLAIN_ASCII.test(text) ? text.length : graphemes(text).reduce((sum, g) => sum + g.width, 0);
}
