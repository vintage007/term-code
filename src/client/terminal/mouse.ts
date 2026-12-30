/** Mysz: zdarzenia z terminala i miejsca na ekranie, które na nie reagują. */

export type MouseButton = 'left' | 'middle' | 'right';

/** Komórka ekranu albo widoku, liczona od zera. */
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
	/** Które to kliknięcie z rzędu w tym samym miejscu: 2 oznacza podwójne. */
	readonly clicks: number;
}
/** Ruch bez wciśniętego przycisku. Terminal zgłasza go tylko wtedy, gdy program o to poprosi. */
export interface HoverEvent extends Point {
	readonly type: 'hover';
}
export interface WheelEvent extends Point, MouseModifiers {
	readonly type: 'wheel';
	/** Kierunek obrotu kółka: 1 oznacza w prawo i w dół. */
	readonly deltaX: number;
	readonly deltaY: number;
}

/**
 * Miejsce na ekranie, które reaguje na mysz. Widok podaje je razem z tekstem (`Span.target`), więc położenie i zasłanianie
 * wynika z tego, co narysowano. Zdarzenia mają położenie względem lewego górnego rogu miejsca.
 */
export interface MouseTarget {
	/** Naciśnięcie dowolnego przycisku. */
	press?(event: MouseEvent): void;
	/** Lewy przycisk naciśnięty i puszczony w tym samym miejscu. */
	click?(event: MouseEvent): void;
	/**
	 * Ruch z wciśniętym przyciskiem, także poza miejscem, w którym się zaczął. `over` to miejsce pod wskaźnikiem. Zwraca
	 * `true`, gdy ruch ma się powtarzać, choć terminal nie przyśle już żadnego zdarzenia, np. żeby widok dalej się przewijał.
	 */
	drag?(event: MouseEvent, over: MouseTarget | undefined): boolean;
	release?(event: MouseEvent): void;
}
export interface MouseHit {
	readonly target: MouseTarget;
	/** Lewy górny róg miejsca na ekranie. */
	readonly origin: Point;
}

const RELEASE_BUTTON = 3,
	SHIFT = 4,
	ALT = 8,
	CTRL = 16,
	MOTION = 32,
	WHEEL = 64,
	/** Dodatkowe przyciski, np. „wstecz”, których nie obsługujemy. */
	EXTRA_BUTTONS = 128;
const BUTTONS: readonly MouseButton[] = ['left', 'middle', 'right'];
/** Kierunki kółka w kolejności kodów xterm: w górę, w dół, w lewo, w prawo. */
const WHEEL_DELTAS = [
	{ deltaX: 0, deltaY: -1 },
	{ deltaX: 0, deltaY: 1 },
	{ deltaX: -1, deltaY: 0 },
	{ deltaX: 1, deltaY: 0 },
];

/** Zdarzenie z kodu xterm. `column` i `row` są liczone od jedynki. Brak oznacza zdarzenie, którego nie obsługujemy. */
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
		// Stary zapis nie mówi, który przycisk puszczono.
		return isMotion
			? { type: 'hover', x: common.x, y: common.y }
			: { type: 'mouse', action: 'release', button: 'left', clicks: 1, ...common };
	}
	const action = isRelease ? 'release' : isMotion ? 'drag' : 'press';
	return { type: 'mouse', action, button: BUTTONS[index]!, clicks: 1, ...common };
}

/** Tyle czasu na następne kliknięcie daje VS Code (`mouseHandler.ts`). */
const MULTI_CLICK_MS = 400;

/** Liczy kliknięcia z rzędu, bo terminal zgłasza każde osobno. Czas mierzy przy odbiorze zdarzenia, a nie przy obsłudze. */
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

/** Co tyle powtarza się przeciąganie, np. poza krawędź widoku. */
const DRAG_REPEAT_MS = 50;
const MIN_DRAG_LINES_PER_SECOND = 30;

/**
 * Ile wierszy przewinąć, gdy wskaźnik jest w wierszu `y` widoku o podanej wysokości; zero, gdy jest w środku. Prędkość jak
 * w VS Code (`dragScrolling.ts`): tym większa, im dalej za krawędzią.
 */
export function dragScrollLines(y: number, height: number): number {
	const distance = y < 0 ? y : Math.max(0, y - height + 1),
		linesPerSecond = Math.max(MIN_DRAG_LINES_PER_SECOND, height * (1 + Math.abs(distance)));
	return Math.sign(distance) * Math.ceil((linesPerSecond * DRAG_REPEAT_MS) / 1000);
}

/** Kieruje zdarzenia do miejsc na ekranie. Ruch i puszczenie dostaje to miejsce, w którym naciśnięto przycisk. */
export class MouseDispatcher {
	private pressed: (MouseHit & { readonly button: MouseButton }) | undefined;
	private repeatTimer: NodeJS.Timeout | undefined;

	constructor(
		private readonly find: (point: Point) => MouseHit | undefined,
		/** Powtórzony ruch mógł zmienić widok, a nie towarzyszy mu żadne zdarzenie. */
		private readonly didRepeatDrag: () => void,
	) {}

	/** Miejsce, w którym naciśnięto przycisk i jeszcze go nie puszczono. */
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
			// Widok mógł się od naciśnięcia przerysować, ale kliknięcie dotyczy tego, co było pod wskaźnikiem na początku.
			pressed.target.click?.(local);
		}
	}

	/** Kończy przeciąganie, np. po naciśnięciu klawisza, który mógł zamknąć widok. */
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
