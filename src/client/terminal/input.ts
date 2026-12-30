/** Zamienia bajty z terminala na zdarzenia klawiatury i myszy: klasyczne kody xterm, protokół kitty i `modifyOtherKeys`. */
import { decodeMouse, type HoverEvent, type MouseEvent, type WheelEvent } from './mouse.js';

export interface KeyEvent {
	readonly type: 'key';
	/** Nazwa klawisza jak w `keybindings.json`, np. `a`, `[`, `pageup`. */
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
	/** Okno terminala dostało albo straciło fokus. */
	| { readonly type: 'focus'; readonly isFocused: boolean }
	/** Odpowiedź terminala, że zna protokół klawiatury kitty. */
	| { readonly type: 'extendedKeys' }
	/** Odpowiedź, którą wysyła każdy terminal; oznacza koniec odpowiedzi na wcześniejsze pytania. */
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
 * Klasyczne bajty sterujące, które nie wynikają z reguły „Ctrl i litera”. `0x1f` to w praktyce `Ctrl+/`.
 * `0x0a` w trybie raw to `Ctrl+J`, bo Enter wysyła wtedy `0x0d`.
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
/** Znaki z Shiftem w układzie US, na którym opierają się skróty VS Code. */
const SHIFTED = new Map(Array.from('~!@#$%^&*()_+{}|:"<>?', (c, i) => [c, "`1234567890-=[]\\;',./"[i]!] as const));

// Pełne i urwane sekwencje. Urwaną zatrzymujemy, bo sieć mogła podzielić ją na porcje.
const CSI = /^\x1b\[([<=>?]?)([\d;:]*)([ -/]*)([@-~])/;
const SS3 = /^\x1bO([A-Za-z])/;
/** Stary zapis myszy: po kodzie są trzy znaki. Bez rozpoznania trafiłyby do dokumentu jako tekst. */
const LEGACY_MOUSE = /^\x1b\[M([^])([^])([^])/;
const LEGACY_MOUSE_OFFSET = 32;
const STRING_SEQUENCE = /^\x1b[\]P_^X][^\x07\x1b]*(?:\x07|\x1b\\)/;
const INCOMPLETE = /^\x1b(?:\x1b?(?:\[[0-?]*[ -/]*|O)?|\[M[^]{0,2}|[\]P_^X][^\x07\x1b]*\x1b?)$/;
const PRINTABLE = /^[^\x00-\x1f\x7f-\x9f]+/;

export class InputDecoder {
	private buffer = '';
	private pasting = false;
	/** Terminal odpowiedział na pierwsze pytanie, więc dalsze znaki pochodzą już z trybu raw. */
	private hasAnswered = false;

	/** Czekamy na dalszy ciąg sekwencji. */
	get isIncomplete(): boolean {
		return this.buffer.length > 0 && !this.pasting;
	}

	feed(data: string): InputEvent[] {
		this.buffer += data;
		return this.drain(false);
	}

	/** Dalszy ciąg nie nadszedł, więc zebrane znaki są samodzielnymi klawiszami, np. Escape. */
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
			// Zanim program włączył tryb raw, system zamieniał Enter na nowy wiersz.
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
		// Escape przed klawiszem oznacza Alt.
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

/** Klawisz, który w układzie US wpisuje podany znak. */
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
	// Pozostałe kody z prywatnego zakresu Unicode to klawisze, których nie obsługujemy, np. sam Shift.
	if (code < 32 || code > 0x10ffff || (code >= 0xe000 && code <= 0xf8ff)) {
		return undefined;
	}
	const char = String.fromCodePoint(code);
	return modifiers.ctrl || modifiers.alt || modifiers.meta
		? characterKey(char, modifiers)
		: { type: 'text', text: modifiers.shift ? char.toUpperCase() : char };
}
