import { MenuId } from '../../upstream/commands.js';
import { Disposable, Emitter } from '../../upstream/editor.js';
import type { ServerConnection } from '../connection.js';
import type { RenderedView } from '../editor/renderer.js';
import type { KeyEvent } from '../terminal/input.js';
import { dragScrollLines, type MouseEvent, type MouseTarget, type WheelEvent } from '../terminal/mouse.js';
import { withTarget } from '../terminal/screen.js';
import type { Theme } from '../theme.js';
import { panelHeader } from '../workbench/views.js';
import { TerminalInstance } from './terminalInstance.js';
import { renderTerminal, terminalCursor } from './terminalRenderer.js';

const HEADER_ROWS = 1;
/** Program może pisać bez przerwy. Częstsze rysowanie obciąża tylko łącze SSH. */
const FRAME_MS = 16;

export interface TerminalPanelHost {
	/** Katalog, w którym startuje powłoka. */
	folder(): string | undefined;
	/** Tyle przewiniętych wierszy pamięta każdy terminal. */
	scrollback(): number;
	reportError(message: string): void;
	/** Skończył się ostatni terminal. */
	closed(): void;
	/** Przenosi fokus do panelu, bo go kliknięto. */
	focus(): void;
	/** Otwiera menu w miejscu, w którym naciśnięto prawy przycisk myszy. */
	showMenu(menu: MenuId): void;
}

/** Panel z terminalami. Widać jeden, a pozostałe działają w tle. */
export class TerminalPanel extends Disposable {
	private readonly terminals: TerminalInstance[] = [];
	private active: TerminalInstance | undefined;
	private columns = 80;
	private rows = 1;
	private frameTimer: NodeJS.Timeout | undefined;
	private isFramePending = false;
	/** Terminal, którego programowi wysłano naciśnięcie przycisku; ma też dostać ruch i puszczenie. */
	private mouseReceiver: TerminalInstance | undefined;
	private readonly mouse: MouseTarget = {
		press: event => this.pressMouse(event),
		drag: event => this.dragMouse(event),
		release: event => {
			this.mouseReceiver?.sendMouse(this.clamp(event));
			this.mouseReceiver = undefined;
		},
	};
	/** Nagłówek panelu poza kartami. */
	private readonly headerMouse: MouseTarget = {
		press: ({ button }) => {
			this.host.focus();
			if (button === 'right') {
				this.host.showMenu(MenuId.TerminalTabEmptyAreaContext);
			}
		},
	};
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	constructor(
		private readonly theme: Theme,
		private readonly connection: ServerConnection,
		private readonly host: TerminalPanelHost,
	) {
		super();
		this._register({
			dispose: () => {
				clearTimeout(this.frameTimer);
				for (const terminal of this.terminals) {
					terminal.dispose();
				}
			},
		});
	}

	/** Rozmiar całego panelu razem z nagłówkiem. */
	layout(width: number, height: number): void {
		this.columns = width;
		this.rows = Math.max(1, height - HEADER_ROWS);
		this.active?.resize(this.columns, this.rows);
	}

	/** Pierwszy terminal powstaje dopiero, gdy użytkownik otworzy panel. */
	ensureTerminal(): void {
		if (!this.active) {
			this.create();
		}
	}

	create(folder = this.host.folder()): void {
		const terminal = new TerminalInstance(this.connection, folder, this.columns, this.rows, this.host.scrollback());
		// Nowy terminal pojawia się za aktywnym, tak jak karta edytora.
		this.terminals.splice(this.active ? this.terminals.indexOf(this.active) + 1 : this.terminals.length, 0, terminal);
		terminal.onDidChange(() => terminal === this.active && this.requestFrame());
		terminal.onDidEnd(problem => {
			if (problem) {
				this.host.reportError(problem);
			}
			this.remove(terminal);
		});
		this.activate(terminal);
	}

	/** Po zmianie ustawienia. Zmniejszenie usuwa najstarsze wiersze. */
	updateScrollback(): void {
		for (const { emulator } of this.terminals) {
			emulator.options.scrollback = this.host.scrollback();
		}
	}

	kill(): void {
		if (this.active) {
			this.remove(this.active);
		}
	}

	switchTerminal(delta: number): void {
		const count = this.terminals.length;
		if (this.active) {
			this.activate(this.terminals[(this.terminals.indexOf(this.active) + delta + count) % count]!);
		}
	}

	sendKey(event: KeyEvent): boolean {
		return this.active?.sendKey(event) ?? false;
	}
	type(text: string): void {
		this.active?.type(text);
	}
	paste(text: string): void {
		this.active?.paste(text);
	}

	scrollLines(lines: number): void {
		this.active?.emulator.scrollLines(lines);
		this.didChange.fire();
	}
	scrollPages(pages: number): void {
		this.active?.emulator.scrollPages(pages);
		this.didChange.fire();
	}
	scrollToEnd(direction: 1 | -1): void {
		const emulator = this.active?.emulator;
		if (direction > 0) {
			emulator?.scrollToBottom();
		} else {
			emulator?.scrollToTop();
		}
		this.didChange.fire();
	}
	/** Usuwa przewiniętą treść, a zostawia wiersz, w którym jest kursor. */
	clear(): void {
		this.active?.selection.clear();
		this.active?.emulator.clear();
		this.didChange.fire();
	}

	//#region Zaznaczanie i mysz
	get hasSelection(): boolean {
		return this.active?.selection.range !== undefined;
	}
	get selectedText(): string {
		return this.active?.selection.text ?? '';
	}
	selectAll(): void {
		this.active?.selection.selectAll();
		this.didChange.fire();
	}
	clearSelection(): void {
		this.active?.selection.clear();
		this.didChange.fire();
	}

	/** Zdarzenie ma położenie względem panelu. Jak w VS Code, kółko dostaje program, o ile je obsługuje. */
	scroll(event: WheelEvent, lines: number): void {
		const { active } = this;
		if (!active || active.sendMouse(this.clamp({ ...event, y: event.y - HEADER_ROWS }))) {
			return;
		}
		if (active.emulator.buffer.active.type === 'alternate') {
			// Program pełnoekranowy bez obsługi myszy, np. `less`, nie ma przewiniętej treści, więc dostaje strzałki.
			const key = { type: 'key', key: lines < 0 ? 'up' : 'down', ctrl: false, shift: false, alt: false, meta: false } as const;
			for (let i = 0; i < Math.abs(lines); i++) {
				active.sendKey(key);
			}
			return;
		}
		this.scrollLines(lines);
	}

	/** Program, który włączył mysz, dostaje ją zamiast zaznaczania. `Shift` pozwala mimo to zaznaczać. */
	private pressMouse(event: MouseEvent): void {
		this.host.focus();
		const { active } = this;
		if (!active) {
			return;
		}
		if (!event.shift && active.sendMouse(event)) {
			this.mouseReceiver = active;
		} else if (event.button === 'right') {
			this.host.showMenu(MenuId.TerminalInstanceContext);
		} else if (event.button === 'left') {
			if (event.shift && event.clicks === 1) {
				active.selection.extend(event);
			} else {
				active.selection.start(event, event.clicks);
			}
			this.didChange.fire();
		}
	}

	private dragMouse(event: MouseEvent): boolean {
		if (this.mouseReceiver) {
			this.mouseReceiver.sendMouse(this.clamp(event));
			return false;
		}
		if (!this.active || event.button !== 'left') {
			return false;
		}
		const lines = dragScrollLines(event.y, this.rows);
		this.active.emulator.scrollLines(lines);
		this.active.selection.extend(event);
		this.didChange.fire();
		return lines !== 0;
	}

	/** Program nie spodziewa się wskaźnika poza swoim ekranem. */
	private clamp<T extends MouseEvent | WheelEvent>(event: T): T {
		return {
			...event,
			x: Math.max(0, Math.min(this.columns - 1, event.x)),
			y: Math.max(0, Math.min(this.rows - 1, event.y)),
		};
	}
	//#endregion

	render(hasFocus: boolean): RenderedView {
		const { active, theme, terminals } = this;
		const tabs = terminals.map(terminal => ({
			name: terminal.title.slice(terminal.title.lastIndexOf('/') + 1),
			target: {
				press: ({ button }: MouseEvent): void => {
					this.activate(terminal);
					this.host.focus();
					if (button === 'right') {
						this.host.showMenu(MenuId.TerminalTabContext);
					}
				},
			},
		}));
		const header = withTarget(
			panelHeader(theme, this.columns, 'TERMINAL', tabs, active ? terminals.indexOf(active) : -1),
			this.headerMouse,
		);
		if (!active) {
			return { rows: [header], cursor: undefined };
		}
		const cursor = hasFocus ? terminalCursor(active.emulator) : undefined;
		return {
			rows: [header, ...renderTerminal(theme, active.emulator, active.selection.range).map(row => withTarget(row, this.mouse))],
			cursor: cursor && { x: cursor.x, y: cursor.y + HEADER_ROWS },
		};
	}

	private activate(terminal: TerminalInstance): void {
		this.active = terminal;
		terminal.resize(this.columns, this.rows);
		this.didChange.fire();
	}

	private remove(terminal: TerminalInstance): void {
		const index = this.terminals.indexOf(terminal);
		if (index < 0) {
			return;
		}
		this.terminals.splice(index, 1);
		if (terminal === this.mouseReceiver) {
			this.mouseReceiver = undefined;
		}
		terminal.dispose();
		if (terminal !== this.active) {
			this.didChange.fire();
			return;
		}
		this.active = undefined;
		const next = this.terminals[Math.min(index, this.terminals.length - 1)];
		if (next) {
			this.activate(next);
		} else {
			this.host.closed();
		}
	}

	private requestFrame(): void {
		if (this.frameTimer) {
			this.isFramePending = true;
			return;
		}
		this.didChange.fire();
		this.frameTimer = setTimeout(() => {
			this.frameTimer = undefined;
			if (this.isFramePending) {
				this.isFramePending = false;
				this.requestFrame();
			}
		}, FRAME_MS);
	}
}
