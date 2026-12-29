import { Disposable, Emitter } from '../../upstream/editor.js';
import type { ServerConnection } from '../connection.js';
import type { RenderedView } from '../editor/renderer.js';
import type { KeyEvent } from '../terminal/input.js';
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
	reportError(message: string): void;
	/** Skończył się ostatni terminal. */
	closed(): void;
}

/** Panel z terminalami. Widać jeden, a pozostałe działają w tle. */
export class TerminalPanel extends Disposable {
	private readonly terminals: TerminalInstance[] = [];
	private active: TerminalInstance | undefined;
	private columns = 80;
	private rows = 1;
	private frameTimer: NodeJS.Timeout | undefined;
	private isFramePending = false;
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

	create(): void {
		const terminal = new TerminalInstance(this.connection, this.host.folder(), this.columns, this.rows);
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
		this.active?.emulator.clear();
		this.didChange.fire();
	}

	render(hasFocus: boolean): RenderedView {
		const { active, theme, terminals } = this,
			names = terminals.map(({ title }) => title.slice(title.lastIndexOf('/') + 1));
		const header = panelHeader(theme, this.columns, 'TERMINAL', names, active ? terminals.indexOf(active) : -1);
		if (!active) {
			return { rows: [header], cursor: undefined };
		}
		const cursor = hasFocus ? terminalCursor(active.emulator) : undefined;
		return {
			rows: [header, ...renderTerminal(theme, active.emulator)],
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
