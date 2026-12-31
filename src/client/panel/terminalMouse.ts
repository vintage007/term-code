import type { MouseButton, MouseEvent, MouseModifiers, Point, WheelEvent } from '../terminal/mouse.js';

/** Which mouse the program in the terminal turned on: `mouseTrackingMode` from the emulator and the notation it expects. */
export interface MouseModes {
	readonly tracking: 'none' | 'x10' | 'vt200' | 'drag' | 'any';
	/** The SGR notation (`CSI ? 1006 h`), without a column limit. */
	readonly isSgr: boolean;
}

const BUTTON_CODES: Record<MouseButton, number> = { left: 0, middle: 1, right: 2 };
const RELEASE = 3,
	SHIFT = 4,
	ALT = 8,
	CTRL = 16,
	MOTION = 32,
	WHEEL_UP = 64,
	WHEEL_DOWN = 65;
/** The old notation gives numbers as characters. Larger ones would take two bytes in UTF-8 and the program would misread them. */
const LEGACY_OFFSET = 32,
	MAX_LEGACY_CODE = 0x7f;

/** The bytes that xterm sends to the program after a mouse event. None means that the program did not ask for such events. */
export function encodeMouse(event: MouseEvent | WheelEvent, { tracking, isSgr }: MouseModes): string | undefined {
	const isPress = event.type === 'mouse' && event.action === 'press';
	if (tracking === 'none' || (tracking === 'x10' && !isPress)) {
		return undefined;
	}
	if (event.type === 'wheel') {
		return event.deltaY ? encode(event.deltaY < 0 ? WHEEL_UP : WHEEL_DOWN, event, isSgr, false) : undefined;
	}
	if (event.action === 'drag' && tracking === 'vt200') {
		return undefined;
	}
	const isRelease = event.action === 'release',
		button = isRelease && !isSgr ? RELEASE : BUTTON_CODES[event.button];
	return encode(button + (event.action === 'drag' ? MOTION : 0), event, isSgr, isRelease);
}

function encode(
	button: number,
	{ x, y, shift, alt, ctrl }: Point & MouseModifiers,
	isSgr: boolean,
	isRelease: boolean,
): string | undefined {
	const code = button + (shift ? SHIFT : 0) + (alt ? ALT : 0) + (ctrl ? CTRL : 0);
	if (isSgr) {
		return `\x1b[<${code};${x + 1};${y + 1}${isRelease ? 'm' : 'M'}`;
	}
	const values = [code, x + 1, y + 1].map(value => value + LEGACY_OFFSET);
	return values.some(value => value > MAX_LEGACY_CODE) ? undefined : `\x1b[M${String.fromCharCode(...values)}`;
}
