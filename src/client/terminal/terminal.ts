import type { ReadStream, WriteStream } from 'node:tty';
import { detectColorMode } from './color.js';
import { InputDecoder, type InputEvent } from './input.js';
import { ClickCounter } from './mouse.js';
import { Screen } from './screen.js';

/** Tyle czekamy, zanim uznamy samotny znak ESC za klawisz Escape. */
const ESCAPE_TIMEOUT_MS = 50;

/** Przyciski, ruch z wciśniętym przyciskiem i zapis bez limitu kolumn. Sam ruch myszy obciążałby tylko łącze SSH. */
const MOUSE_ON = '\x1b[?1000h\x1b[?1002h\x1b[?1006h',
	/** Terminal ma jeden tryb śledzenia naraz, więc po wyłączeniu ruchu trzeba przywrócić poprzedni. */
	HOVER_ON = '\x1b[?1003h',
	HOVER_OFF = '\x1b[?1003l\x1b[?1000h\x1b[?1002h',
	FOCUS_ON = '\x1b[?1004h',
	FOCUS_OFF = '\x1b[?1004l',
	MOUSE_OFF = '\x1b[?1006l\x1b[?1003l\x1b[?1002l\x1b[?1000l';
const ENTER = `\x1b[?1049h\x1b[2J\x1b[?2004h\x1b[5 q${MOUSE_ON}`;
const ASK_FOR_EXTENDED_KEYS = '\x1b[?u\x1b[c';
const KITTY_KEYS_ON = '\x1b[>1u',
	KITTY_KEYS_OFF = '\x1b[<u';
const XTERM_KEYS_ON = '\x1b[>4;2m',
	XTERM_KEYS_OFF = '\x1b[>4m';
const LEAVE = `${MOUSE_OFF}${FOCUS_OFF}\x1b[?2004l\x1b[0 q\x1b[0m\x1b[?25h\x1b[?1049l`;

const CONSOLE_METHODS = ['debug', 'error', 'info', 'log', 'trace', 'warn'] as const;

/**
 * Moduły VS Code wypisują ostrzeżenia przez `console`, czasem z treścią otwartego pliku. Na pełnym ekranie zepsułyby
 * obraz, a sekwencje sterujące z pliku ominęłyby filtr i trafiły do terminala. Zwraca funkcję, która cofa wyciszenie.
 */
function muteConsole(): () => void {
	const original = { ...console };
	for (const method of CONSOLE_METHODS) {
		console[method] = () => undefined;
	}
	return () => Object.assign(console, original);
}

/** Terminal użytkownika: tryb pełnoekranowy, klawisze, mysz i rysowanie. `restore` zawsze przywraca stan sprzed startu. */
export class Terminal {
	readonly screen: Screen;
	onInput: (events: InputEvent[]) => void = () => undefined;
	onResize: () => void = () => undefined;
	/** Terminal zniknął, np. po zerwaniu SSH. */
	onLost: () => void = () => undefined;

	private readonly decoder = new InputDecoder();
	private readonly clickCounter = new ClickCounter();
	private escapeTimer: NodeJS.Timeout | undefined;
	private escapeFlush: NodeJS.Immediate | undefined;
	private leaveKeys = '';
	private reportsHover = false;
	private reportsFocus = false;
	private unmuteConsole: () => void = () => undefined;
	private active = false;

	constructor(
		private readonly input: ReadStream,
		private readonly output: WriteStream,
		private readonly env: NodeJS.ProcessEnv,
	) {
		this.screen = new Screen(detectColorMode(env), output.columns, output.rows);
	}

	get columns(): number {
		return this.output.columns;
	}
	get rows(): number {
		return this.output.rows;
	}

	start(): void {
		this.active = true;
		this.unmuteConsole = muteConsole();
		this.input.setRawMode(true);
		this.input.setEncoding('utf8');
		this.input.on('data', (data: string) => this.receive(data));
		this.input.on('end', () => this.onLost()).on('error', () => this.onLost());
		this.output.on('error', () => this.onLost());
		this.output.on('resize', () => {
			this.screen.resize(this.columns, this.rows);
			this.write('\x1b[0m\x1b[2J');
			this.onResize();
		});
		this.write(ENTER + ASK_FOR_EXTENDED_KEYS);
	}

	draw(cursor: { readonly x: number; readonly y: number } | undefined): void {
		// `flush` zapamiętuje, co już widać. Przed startem nic nie trafia na ekran, więc pierwsza klatka byłaby niepełna.
		if (this.active) {
			this.write(this.screen.flush(cursor));
		}
	}

	/** Zgłaszanie ruchu myszy bez wciśniętego przycisku. */
	setHoverReporting(isEnabled: boolean): void {
		if (isEnabled !== this.reportsHover) {
			this.reportsHover = isEnabled;
			this.write(isEnabled ? HOVER_ON : HOVER_OFF);
		}
	}

	/** Zgłaszanie, że użytkownik przeszedł do innego okna. */
	setFocusReporting(isEnabled: boolean): void {
		if (isEnabled !== this.reportsFocus) {
			this.reportsFocus = isEnabled;
			this.write(isEnabled ? FOCUS_ON : FOCUS_OFF);
		}
	}

	/** Kopiuje tekst do schowka komputera użytkownika, także przez SSH (OSC 52). */
	copyToClipboard(text: string): void {
		this.write(`\x1b]52;c;${Buffer.from(text).toString('base64')}\x07`);
	}

	restore(): void {
		if (!this.active) {
			return;
		}
		this.write(this.leaveKeys + LEAVE);
		this.active = false;
		this.unmuteConsole();
		clearTimeout(this.escapeTimer);
		clearImmediate(this.escapeFlush);
		this.input.setRawMode(false);
		this.input.pause();
	}

	private write(data: string): void {
		if (this.active) {
			this.output.write(data);
		}
	}

	private receive(data: string): void {
		clearTimeout(this.escapeTimer);
		clearImmediate(this.escapeFlush);
		this.dispatch(this.decoder.feed(data));
		if (this.decoder.isIncomplete) {
			// Długie rysowanie może opóźnić odczyt ponad limit. `setImmediate` pozwala najpierw odebrać dane, które już czekają.
			this.escapeTimer = setTimeout(() => {
				this.escapeFlush = setImmediate(() => this.dispatch(this.decoder.flush()));
			}, ESCAPE_TIMEOUT_MS);
		}
	}

	private dispatch(events: InputEvent[]): void {
		for (const event of events) {
			if (event.type === 'extendedKeys') {
				this.enableKeys(KITTY_KEYS_ON, KITTY_KEYS_OFF);
			}
			// Terminal.app wypisuje tę sekwencję na ekran, zamiast ją zignorować.
			if (event.type === 'deviceAttributes' && this.env['TERM_PROGRAM'] !== 'Apple_Terminal') {
				this.enableKeys(XTERM_KEYS_ON, XTERM_KEYS_OFF);
			}
		}
		if (events.length) {
			this.onInput(events.map(event => (event.type === 'mouse' ? this.clickCounter.count(event) : event)));
		}
	}

	/** Włącza pierwszy obsługiwany sposób rozróżniania skrótów takich jak `Ctrl+Shift+[`. */
	private enableKeys(on: string, off: string): void {
		if (this.leaveKeys) {
			return;
		}
		this.leaveKeys = off;
		this.write(on);
	}
}
