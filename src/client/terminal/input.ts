/** Turns bytes from the terminal into keyboard and mouse events: classic xterm codes, the kitty protocol and `modifyOtherKeys`. */
import { decodeMouse, type HoverEvent, type MouseEvent, type WheelEvent } from './mouse.js';

export interface KeyEvent {
	readonly type: 'key';
	/** The key name as in `keybindings.json`, e.g. `a`, `[`, `pageup`. */
	readonly key: string;
	readonly ctrl: boolean;
	readonly shift: boolean;
	readonly alt: boolean;
	readonly meta: boolean;
}
export type InputEvent =
	| KeyEvent
	| MouseEvent
	| WheelEvent
	| HoverEvent
	| { readonly type: 'text' | 'paste'; readonly text: string }
	/** The terminal window got or lost the focus. */
	| { readonly type: 'focus'; readonly isFocused: boolean }
	/** The terminal's answer that it knows the kitty keyboard protocol. */
	| { readonly type: 'extendedKeys' }
	/** An answer that every terminal sends; it marks the end of the answers to earlier questions. */
	| { readonly type: 'deviceAttributes' };

const NO_MODIFIERS = { ctrl: false, shift: false, alt: false, meta: false };
type Modifiers = typeof NO_MODIFIERS;

const PASTE_START = '\x1b[200~',
	PASTE_END = '\x1b[201~';
const LETTER_KEYS: Record<string, string> = {
	A: 'up',
	B: 'down',
	C: 'right',
	D: 'left',
	F: 'end',
	H: 'home',
	P: 'f1',
	Q: 'f2',
	R: 'f3',
	S: 'f4',
};
const TILDE_KEYS: Record<number, string> = {
	1: 'home',
	2: 'insert',
	3: 'delete',
	4: 'end',
	5: 'pageup',
	6: 'pagedown',
	7: 'home',
	8: 'end',
	11: 'f1',
	12: 'f2',
	13: 'f3',
	14: 'f4',
	15: 'f5',
	17: 'f6',
	18: 'f7',
	19: 'f8',
	20: 'f9',
	21: 'f10',
	23: 'f11',
	24: 'f12',
};
const CODE_KEYS: Record<number, string> = {
	9: 'tab',
	13: 'enter',
	27: 'escape',
	32: 'space',
	127: 'backspace',
	57414: 'enter',
	57417: 'left',
	57418: 'right',
	57419: 'up',
	57420: 'down',
	57421: 'pageup',
	57422: 'pagedown',
	57423: 'home',
	57424: 'end',
	57425: 'insert',
	57426: 'delete',
};
/**
 * Classic control bytes that do not follow from the "Ctrl and a letter" rule. `0x1f` is in practice `Ctrl+/`. `0x0a` in raw mode is
 * `Ctrl+J`, because Enter then sends `0x0d`.
 */
const CONTROL_KEYS: Record<number, readonly [string, boolean]> = {
	0x00: ['space', true],
	0x09: ['tab', false],
	0x0d: ['enter', false],
	0x1b: ['escape', false],
	0x1c: ['\\', true],
	0x1d: [']', true],
	0x1e: ['6', true],
	0x1f: ['/', true],
	0x7f: ['backspace', false],
};
/** Characters with Shift in the US layout, on which VS Code shortcuts are based. */
const SHIFTED = new Map(Array.from('~!@#$%^&*()_+{}|:"<>?', (c, i) => [c, "`1234567890-=[]\\;',./"[i]!] as const));

// Complete and cut-off sequences. We hold a cut-off one, because the network may have split it into chunks.
const CSI = /^\x1b\[([<=>?]?)([\d;:]*)([ -/]*)([@-~])/;
const SS3 = /^\x1bO([A-Za-z])/;
/** The old mouse notation: three characters follow the code. If not recognized, they would end up in the document as text. */
const LEGACY_MOUSE = /^\x1b\[M([^])([^])([^])/;
const LEGACY_MOUSE_OFFSET = 32;
const STRING_SEQUENCE = /^\x1b[\]P_^X][^\x07\x1b]*(?:\x07|\x1b\\)/;
const INCOMPLETE = /^\x1b(?:\x1b?(?:\[[0-?]*[ -/]*|O)?|\[M[^]{0,2}|[\]P_^X][^\x07\x1b]*\x1b?)$/;
const PRINTABLE = /^[^\x00-\x1f\x7f-\x9f]+/;

export class InputDecoder {
	private buffer = '';
	private pasting = false;
	/** The terminal answered the first question, so further characters already come from raw mode. */
	private hasAnswered = false;

	/** We are waiting for the rest of a sequence. */
	get isIncomplete(): boolean {
		return this.buffer.length > 0 && !this.pasting;
	}

	/** What we hold is this whole chunk, so nothing came together with it. */
	holdsOnly(chunk: string): boolean {
		return this.buffer === chunk;
	}

	/** Together with this chunk, what we hold becomes a complete sequence. */
	isCompletedBy(chunk: string): boolean {
		const input = this.buffer + chunk;
		return [CSI, SS3, LEGACY_MOUSE, STRING_SEQUENCE].some(sequence => sequence.test(input));
	}

	feed(data: string): InputEvent[] {
		this.buffer += data;
		return this.drain(false);
	}

	/** The rest did not arrive, so the collected characters are keys on their own, e.g. Escape. */
	flush(): InputEvent[] {
		return this.pasting ? [] : this.drain(true);
	}

	private drain(final: boolean): InputEvent[] {
		const events: InputEvent[] = [];
		while (this.buffer) {
			if (this.buffer.startsWith(PASTE_START)) {
				this.pasting = true;
			}
			if (this.pasting) {
				const end = this.buffer.indexOf(PASTE_END);
				if (end < 0) {
					break;
				}
				events.push({ type: 'paste', text: this.buffer.slice(PASTE_START.length, end) });
				this.buffer = this.buffer.slice(end + PASTE_END.length);
				this.pasting = false;
				continue;
			}
			if (!final && INCOMPLETE.test(this.buffer)) {
				break;
			}
			const [event, length] = this.next(this.buffer);
			this.buffer = this.buffer.slice(length);
			if (event) {
				events.push(event);
			}
		}
		return events;
	}

	private next(input: string): [InputEvent | undefined, number] {
		const printable = PRINTABLE.exec(input);
		if (printable) {
			return [{ type: 'text', text: printable[0] }, printable[0].length];
		}
		if (input[0] === '\n' && !this.hasAnswered) {
			// Before the program turned on raw mode, the system converted Enter to a new line.
			return [key('enter'), 1];
		}
		if (input[0] !== '\x1b') {
			return [controlKey(input.charCodeAt(0)), 1];
		}
		const mouse = LEGACY_MOUSE.exec(input);
		if (mouse) {
			const [code, column, row] = mouse.slice(1).map(char => char.charCodeAt(0) - LEGACY_MOUSE_OFFSET);
			return [decodeMouse(code!, column!, row!, false), mouse[0].length];
		}
		const csi = CSI.exec(input);
		if (csi) {
			const event = decodeCsi(csi[1]!, csi[2]!, csi[4]!);
			this.hasAnswered ||= event?.type === 'deviceAttributes';
			return [event, csi[0].length];
		}
		const ss3 = SS3.exec(input);
		if (ss3 && LETTER_KEYS[ss3[1]!]) {
			return [key(LETTER_KEYS[ss3[1]!]!), ss3[0].length];
		}
		const string = STRING_SEQUENCE.exec(input);
		if (string) {
			return [undefined, string[0].length];
		}
		if (input.length === 1) {
			return [key('escape'), 1];
		}
		// Escape before a key means Alt.
		const [event, length] = input[1] === '\x1b' && input.length > 2 ? this.next(input.slice(1)) : simpleKey(input.slice(1));
		return [event?.type === 'key' ? { ...event, alt: true } : event, length + 1];
	}
}

const key = (name: string, modifiers: Modifiers = NO_MODIFIERS): KeyEvent => ({ type: 'key', key: name, ...modifiers });

function controlKey(code: number): KeyEvent | undefined {
	const known = CONTROL_KEYS[code];
	if (known) {
		return key(known[0], { ...NO_MODIFIERS, ctrl: known[1] });
	}
	return code < 0x1b ? key(String.fromCharCode(code + 0x60), { ...NO_MODIFIERS, ctrl: true }) : undefined;
}

function simpleKey(input: string): [KeyEvent | undefined, number] {
	const char = String.fromCodePoint(input.codePointAt(0)!);
	return [char < ' ' || char === '\x7f' ? controlKey(char.charCodeAt(0)) : characterKey(char, NO_MODIFIERS), char.length];
}

/** The key that types the given character in the US layout. */
export function characterKey(char: string, modifiers: Modifiers = NO_MODIFIERS): KeyEvent {
	const base = SHIFTED.get(char) ?? char.toLowerCase();
	return key(base === ' ' ? 'space' : base, { ...modifiers, shift: modifiers.shift || base !== char });
}

function decodeCsi(prefix: string, parameters: string, final: string): InputEvent | undefined {
	if (prefix === '?') {
		return final === 'u' ? { type: 'extendedKeys' } : final === 'c' ? { type: 'deviceAttributes' } : undefined;
	}
	if (prefix === '<' && (final === 'M' || final === 'm')) {
		const [code, column, row] = parameters.split(';').map(Number);
		return decodeMouse(code ?? NaN, column ?? NaN, row ?? NaN, final === 'm');
	}
	if (prefix) {
		return undefined;
	}
	if (!parameters && (final === 'I' || final === 'O')) {
		return { type: 'focus', isFocused: final === 'I' };
	}
	const values = parameters.split(';').map(group => group.split(':').map(value => (value === '' ? undefined : Number(value))));
	const first = values[0]?.[0] ?? 1,
		mask = (values[1]?.[0] ?? 1) - 1;
	const isRelease = values[1]?.[1] === 3;
	if (isRelease) {
		return undefined;
	}
	const modifiers: Modifiers = { shift: (mask & 1) !== 0, alt: (mask & 2) !== 0, ctrl: (mask & 4) !== 0, meta: (mask & 8) !== 0 };
	if (final === 'Z') {
		return key('tab', { ...modifiers, shift: true });
	}
	if (final === 'u') {
		return codeKey(first, modifiers);
	}
	if (final === '~') {
		return first === 27 && values[2]?.[0] !== undefined
			? codeKey(values[2][0], modifiers)
			: TILDE_KEYS[first]
				? key(TILDE_KEYS[first], modifiers)
				: undefined;
	}
	return LETTER_KEYS[final] ? key(LETTER_KEYS[final], modifiers) : undefined;
}

function codeKey(code: number, modifiers: Modifiers): InputEvent | undefined {
	if (CODE_KEYS[code]) {
		return key(CODE_KEYS[code], modifiers);
	}
	// The other codes from the private Unicode range are keys that we do not support, e.g. Shift alone.
	if (code < 32 || code > 0x10ffff || (code >= 0xe000 && code <= 0xf8ff)) {
		return undefined;
	}
	const char = String.fromCodePoint(code);
	return modifiers.ctrl || modifiers.alt || modifiers.meta
		? characterKey(char, modifiers)
		: { type: 'text', text: modifiers.shift ? char.toUpperCase() : char };
}
