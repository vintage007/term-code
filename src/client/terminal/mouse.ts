/** The mouse: events from the terminal and places on the screen that react to them. */

export type MouseButton = 'left' | 'middle' | 'right';

/** A cell of the screen or a view, counted from zero. */
export interface Point {
	readonly x: number;
	readonly y: number;
}
export interface MouseModifiers {
	readonly shift: boolean;
	readonly alt: boolean;
	readonly ctrl: boolean;
}

export interface MouseEvent extends Point, MouseModifiers {
	readonly type: 'mouse';
	readonly action: 'press' | 'drag' | 'release';
	readonly button: MouseButton;
	/** Which click in a row at the same place it is: 2 means a double click. */
	readonly clicks: number;
}
/** Movement without a pressed button. The terminal reports it only when the program asks for it. */
export interface HoverEvent extends Point {
	readonly type: 'hover';
}
export interface WheelEvent extends Point, MouseModifiers {
	readonly type: 'wheel';
	/** The direction of the wheel: 1 means right and down. */
	readonly deltaX: number;
	readonly deltaY: number;
}

/**
 * A place on the screen that reacts to the mouse. A view gives it together with the text (`Span.target`), so the position and covering
 * follow from what was drawn. Events have a position relative to the top left corner of the place.
 */
export interface MouseTarget {
	/** A press of any button. */
	press?(event: MouseEvent): void;
	/** The left button pressed and released at the same place. */
	click?(event: MouseEvent): void;
	/**
	 * Movement with a pressed button, also outside the place where it started. `over` is the place under the pointer. Returns `true` when
	 * the movement should repeat even though the terminal will send no more events, e.g. so that the view keeps scrolling.
	 */
	drag?(event: MouseEvent, over: MouseTarget | undefined): boolean;
	release?(event: MouseEvent): void;
}
export interface MouseHit {
	readonly target: MouseTarget;
	/** The top left corner of a place on the screen. */
	readonly origin: Point;
}

const RELEASE_BUTTON = 3,
	SHIFT = 4,
	ALT = 8,
	CTRL = 16,
	MOTION = 32,
	WHEEL = 64,
	/** Extra buttons, e.g. "back", which we do not support. */
	EXTRA_BUTTONS = 128;
const BUTTONS: readonly MouseButton[] = ['left', 'middle', 'right'];
/** The wheel directions in the order of xterm codes: up, down, left, right. */
const WHEEL_DELTAS = [
	{ deltaX: 0, deltaY: -1 },
	{ deltaX: 0, deltaY: 1 },
	{ deltaX: -1, deltaY: 0 },
	{ deltaX: 1, deltaY: 0 },
];

/** An event from an xterm code. `column` and `row` are counted from one. None means an event that we do not support. */
export function decodeMouse(
	code: number,
	column: number,
	row: number,
	isRelease: boolean,
): MouseEvent | WheelEvent | HoverEvent | undefined {
	if (![code, column, row].every(Number.isSafeInteger) || code < 0 || code >= EXTRA_BUTTONS || column < 1 || row < 1) {
		return undefined;
	}
	const common = {
		x: column - 1,
		y: row - 1,
		shift: (code & SHIFT) !== 0,
		alt: (code & ALT) !== 0,
		ctrl: (code & CTRL) !== 0,
	};
	const index = code & RELEASE_BUTTON;
	if (code & WHEEL) {
		return { type: 'wheel', ...common, ...WHEEL_DELTAS[index]! };
	}
	const isMotion = (code & MOTION) !== 0;
	if (index === RELEASE_BUTTON) {
		// The old notation does not say which button was released.
		return isMotion
			? { type: 'hover', x: common.x, y: common.y }
			: { type: 'mouse', action: 'release', button: 'left', clicks: 1, ...common };
	}
	const action = isRelease ? 'release' : isMotion ? 'drag' : 'press';
	return { type: 'mouse', action, button: BUTTONS[index]!, clicks: 1, ...common };
}

/** How much time VS Code gives for the next click (`mouseHandler.ts`). */
const MULTI_CLICK_MS = 400;

/**
 * Counts clicks in a row, because the terminal reports each one separately. Measures time when the event is received, not when it is
 * handled.
 */
export class ClickCounter {
	private last: { readonly event: MouseEvent; readonly time: number } | undefined;

	count(event: MouseEvent, time = Date.now()): MouseEvent {
		const { last } = this;
		if (event.action !== 'press') {
			return { ...event, clicks: last?.event.clicks ?? 1 };
		}
		const isRepeated =
			last !== undefined &&
			time - last.time <= MULTI_CLICK_MS &&
			event.button === last.event.button &&
			event.x === last.event.x &&
			event.y === last.event.y;
		const counted = { ...event, clicks: isRepeated ? last.event.clicks + 1 : 1 };
		this.last = { event: counted, time };
		return counted;
	}
}

/** How often a drag repeats, e.g. past the edge of a view. */
const DRAG_REPEAT_MS = 50;
const MIN_DRAG_LINES_PER_SECOND = 30;

/**
 * How many lines to scroll when the pointer is in line `y` of a view of the given height; zero when it is inside. The speed is as in VS
 * Code (`dragScrolling.ts`): the further past the edge, the higher.
 */
export function dragScrollLines(y: number, height: number): number {
	const distance = y < 0 ? y : Math.max(0, y - height + 1),
		linesPerSecond = Math.max(MIN_DRAG_LINES_PER_SECOND, height * (1 + Math.abs(distance)));
	return Math.sign(distance) * Math.ceil((linesPerSecond * DRAG_REPEAT_MS) / 1000);
}

/** Directs events to places on the screen. The place where the button was pressed gets the movement and the release. */
export class MouseDispatcher {
	private pressed: (MouseHit & { readonly button: MouseButton }) | undefined;
	private repeatTimer: NodeJS.Timeout | undefined;

	constructor(
		private readonly find: (point: Point) => MouseHit | undefined,
		/** A repeated movement may have changed the view, and no event accompanies it. */
		private readonly didRepeatDrag: () => void,
	) {}

	/** The place where a button was pressed and not yet released. */
	get pressedTarget(): MouseTarget | undefined {
		return this.pressed?.target;
	}

	handle(event: MouseEvent): void {
		clearTimeout(this.repeatTimer);
		if (event.action === 'press') {
			const hit = this.find(event);
			this.pressed = hit && { ...hit, button: event.button };
			hit?.target.press?.(relativeTo(hit.origin, event));
			return;
		}
		const { pressed } = this;
		if (pressed?.button !== event.button) {
			return;
		}
		if (event.action === 'drag') {
			this.drag(pressed, event);
			return;
		}
		const local = relativeTo(pressed.origin, event);
		this.pressed = undefined;
		pressed.target.release?.(local);
		if (event.button === 'left' && isSamePoint(this.find(event)?.origin, pressed.origin)) {
			// The view may have been redrawn since the press, but the click concerns what was under the pointer at the start.
			pressed.target.click?.(local);
		}
	}

	/** Ends a drag, e.g. after a key press that may have closed the view. */
	cancel(): void {
		clearTimeout(this.repeatTimer);
		this.pressed = undefined;
	}

	private drag(pressed: MouseHit, event: MouseEvent): void {
		if (pressed.target.drag?.(relativeTo(pressed.origin, event), this.find(event)?.target)) {
			this.repeatTimer = setTimeout(() => {
				this.drag(pressed, event);
				this.didRepeatDrag();
			}, DRAG_REPEAT_MS);
		}
	}
}

const relativeTo = (origin: Point, event: MouseEvent): MouseEvent => ({ ...event, x: event.x - origin.x, y: event.y - origin.y });
const isSamePoint = (a: Point | undefined, b: Point): boolean => a?.x === b.x && a.y === b.y;
