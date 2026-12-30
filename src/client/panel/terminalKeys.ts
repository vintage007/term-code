import type { KeyEvent } from '../terminal/input.js';

export interface TerminalModes {
	readonly applicationCursorKeysMode: boolean;
	readonly bracketedPasteMode: boolean;
}

const PASTE_START = '\x1b[200~',
	PASTE_END = '\x1b[201~';
/** Keys with a letter at the end of the code, e.g. `ESC [ A`. */
const LETTER_KEYS: Record<string, string> = { up: 'A', down: 'B', right: 'C', left: 'D', home: 'H', end: 'F' };
const FUNCTION_LETTERS: Record<string, string> = { f1: 'P', f2: 'Q', f3: 'R', f4: 'S' };
/** Keys with a number, e.g. `ESC [ 5 ~`. */
const NUMBER_KEYS: Record<string, number> = {
	insert: 2,
	delete: 3,
	pageup: 5,
	pagedown: 6,
	f5: 15,
	f6: 17,
	f7: 18,
	f8: 19,
	f9: 20,
	f10: 21,
	f11: 23,
	f12: 24,
};
/** Keys without a code of their own with `Ctrl`: a character and the same character with Shift give one byte. */
const CONTROL_KEYS: Record<string, string> = {
	space: '\x00',
	'2': '\x00',
	'[': '\x1b',
	'\\': '\x1c',
	']': '\x1d',
	'6': '\x1e',
	'/': '\x1f',
	'-': '\x1f',
	backspace: '\x08',
};
const PLAIN_KEYS: Record<string, string> = { enter: '\r', tab: '\t', escape: '\x1b', backspace: '\x7f', space: ' ' };
const SHIFTED = new Map(Array.from("`1234567890-=[]\\;',./", (c, i) => [c, '~!@#$%^&*()_+{}|:"<>?'[i]!] as const));

/**
 * The bytes that xterm sends to the program after a key press. None means a shortcut that a classic terminal cannot pass on, e.g.
 * `Ctrl+Shift+E`; so the program window can use it.
 */
export function encodeKey(event: KeyEvent, { applicationCursorKeysMode }: TerminalModes): string | undefined {
	const { key, ctrl, shift, alt, meta } = event;
	if (meta) {
		return undefined;
	}
	const modifier = 1 + (shift ? 1 : 0) + (alt ? 2 : 0) + (ctrl ? 4 : 0);
	const letter = LETTER_KEYS[key] ?? FUNCTION_LETTERS[key];
	if (letter) {
		const isShort = FUNCTION_LETTERS[key] !== undefined || applicationCursorKeysMode;
		return modifier > 1 ? `\x1b[1;${modifier}${letter}` : `\x1b${isShort ? 'O' : '['}${letter}`;
	}
	if (NUMBER_KEYS[key]) {
		return `\x1b[${NUMBER_KEYS[key]}${modifier > 1 ? `;${modifier}` : ''}~`;
	}
	if (key === 'tab' && shift && !ctrl) {
		return '\x1b[Z';
	}
	const text = ctrl ? (shift ? undefined : controlCharacter(key)) : (PLAIN_KEYS[key] ?? printable(key, shift));
	return text === undefined ? undefined : alt ? `\x1b${text}` : text;
}

function controlCharacter(key: string): string | undefined {
	return /^[a-z]$/.test(key) ? String.fromCharCode(key.charCodeAt(0) & 0x1f) : CONTROL_KEYS[key];
}

function printable(key: string, shift: boolean): string | undefined {
	if (Array.from(key).length !== 1) {
		return undefined;
	}
	return shift ? (SHIFTED.get(key) ?? key.toUpperCase()) : key;
}

/** The program must tell pasted text from typing, so the text must not end the paste by itself. */
export function encodePaste(text: string, { bracketedPasteMode }: TerminalModes): string {
	const lines = text.replace(/\r?\n/g, '\r');
	return bracketedPasteMode ? PASTE_START + lines.replaceAll('\x1b', '␛') + PASTE_END : lines;
}
