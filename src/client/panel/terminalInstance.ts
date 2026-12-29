import unicode11 from '@xterm/addon-unicode11';
import headless from '@xterm/headless';
import { MAX_TERMINAL_INPUT_LENGTH, TERMINAL_SCROLLBACK_ROWS } from '../../shared/limits.js';
import type { TerminalEvent } from '../../shared/protocol.js';
import { Disposable, Emitter } from '../../upstream/editor.js';
import type { ServerConnection } from '../connection.js';
import type { KeyEvent } from '../terminal/input.js';
import { encodeKey, encodePaste } from './terminalKeys.js';

export type Emulator = InstanceType<typeof headless.Terminal>;

let nextId = 1;

/** Jedna powłoka: proces działa na serwerze, a jego sekwencje sterujące wykonuje tylko emulator w pamięci. */
export class TerminalInstance extends Disposable {
	readonly emulator: Emulator;
	title = '';
	private readonly id = nextId++;
	private readonly didChange = this._register(new Emitter<void>());
	/** Zmieniła się treść albo tytuł. */
	readonly onDidChange = this.didChange.event;
	private readonly didEnd = this._register(new Emitter<string | undefined>());
	/** Powłoka się skończyła. Tekst wyjaśnia, dlaczego, jeśli nie był to zwykły koniec. */
	readonly onDidEnd = this.didEnd.event;

	constructor(
		private readonly connection: ServerConnection,
		cwd: string | undefined,
		private columns: number,
		private rows: number,
	) {
		super();
		this.emulator = new headless.Terminal({
			cols: columns,
			rows,
			scrollback: TERMINAL_SCROLLBACK_ROWS,
			allowProposedApi: true,
		});
		this.emulator.loadAddon(new unicode11.Unicode11Addon());
		this.emulator.unicode.activeVersion = '11';
		this._register(this.emulator);
		// Odpowiedzi emulatora na pytania programu, np. o położenie kursora.
		this._register(this.emulator.onData(data => this.input(data)));
		this._register(connection.onTerminalEvent('run', { id: this.id, cwd, columns, rows })(event => this.handle(event)));
	}

	private handle(event: TerminalEvent): void {
		switch (event.type) {
			case 'data':
				this.emulator.write(event.data, () => {
					this.send('acknowledge', { id: this.id, characters: event.data.length });
					this.didChange.fire();
				});
				return;
			case 'title':
				this.title = event.title;
				this.didChange.fire();
				return;
			case 'exit':
				this.didEnd.fire(event.code ? `The terminal process "${this.title}" terminated with exit code: ${event.code}.` : undefined);
				return;
			case 'error':
				this.didEnd.fire(`The terminal process failed to launch: ${event.message}`);
		}
	}

	resize(columns: number, rows: number): void {
		if (columns !== this.columns || rows !== this.rows) {
			this.columns = columns;
			this.rows = rows;
			this.emulator.resize(columns, rows);
			this.send('resize', { id: this.id, columns, rows });
		}
	}

	/** Zwraca `false`, gdy terminal nie umie przekazać tego klawisza. */
	sendKey(event: KeyEvent): boolean {
		const data = encodeKey(event, this.emulator.modes);
		if (data === undefined) {
			return false;
		}
		this.type(data);
		return true;
	}
	/** Pisanie przewija do końca, jak w każdym terminalu. */
	type(text: string): void {
		this.emulator.scrollToBottom();
		this.input(text);
	}
	paste(text: string): void {
		this.type(encodePaste(text, this.emulator.modes));
	}

	private input(data: string): void {
		for (let start = 0; start < data.length; start += MAX_TERMINAL_INPUT_LENGTH) {
			this.send('input', { id: this.id, data: data.slice(start, start + MAX_TERMINAL_INPUT_LENGTH) });
		}
	}

	private send(...args: Parameters<ServerConnection['terminal']>): void {
		// Powłoka mogła się właśnie skończyć; o tym powie osobne zdarzenie.
		this.connection.terminal(...args).catch(() => undefined);
	}
}
