import type { ReadStream, WriteStream } from 'node:tty';
import { format } from 'node:util';
import { detectColorMode } from './color.js';
import { InputDecoder, type InputEvent } from './input.js';
import { ClickCounter } from './mouse.js';
import { Screen } from './screen.js';

/** How long we wait before treating a lone ESC character as the Escape key. */
const ESCAPE_TIMEOUT_MS = 50;
/**
 * The same when ESC came at the end of a longer chunk. Then it is probably the beginning of a key cut in half: macOS passes on at most
 * 1022 bytes at a time, and a slow connection cuts anywhere. Taken for Escape, it would leave the rest, such as `[B`, in the document.
 */
const CUT_SEQUENCE_TIMEOUT_MS = 500;

/**
 * Buttons, movement with a pressed button and the notation without a column limit. Mouse movement alone would only load the SSH connection.
 */
const MOUSE_ON = '\x1b[?1000h\x1b[?1002h\x1b[?1006h',
	/** The terminal has one tracking mode at a time, so after turning movement off the previous one must be restored. */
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
 * VS Code modules print warnings through `console`, sometimes with the content of the open file. In full screen they would break the
 * picture, and control sequences from the file would bypass the filter and reach the terminal. Returns a function that undoes the
 * silencing.
 */
function redirectConsole(report: (message: string) => void): () => void {
	const original = { ...console };
	for (const method of CONSOLE_METHODS) {
		console[method] = (...values: unknown[]) => report(`console.${method} ${format(...values)}`);
	}
	return () => Object.assign(console, original);
}

/** The user's terminal: full-screen mode, keys, the mouse and drawing. `restore` always brings back the state from before the start. */
export class Terminal {
	readonly screen: Screen;
	onInput: (events: InputEvent[]) => void = () => undefined;
	onResize: () => void = () => undefined;
	/** The terminal disappeared, e.g. after the SSH connection dropped. */
	onLost: () => void = () => undefined;
	/** A message from a library. It may contain the content of a file. */
	onConsole: (message: string) => void = () => undefined;

	private readonly decoder = new InputDecoder();
	private readonly clickCounter = new ClickCounter();
	private escapeTimer: NodeJS.Timeout | undefined;
	private escapeFlush: NodeJS.Immediate | undefined;
	/** When the decoder began to wait for the rest of a sequence. */
	private heldSince = 0;
	private leaveKeys = '';
	private reportsHover = false;
	private reportsFocus = false;
	private restoreConsole: () => void = () => undefined;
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
		this.restoreConsole = redirectConsole(message => this.onConsole(message));
		this.input.setRawMode(true);
		this.input.setEncoding('utf8');
		this.input.on('data', (data: string) => this.receive(data));
		this.input.on('end', () => this.onLost()).on('error', () => this.onLost());
		this.output.on('error', () => this.onLost());
		process.on('SIGWINCH', this.redraw);
		this.write(ENTER + ASK_FOR_EXTENDED_KEYS);
	}

	draw(cursor: { readonly x: number; readonly y: number } | undefined): void {
		// `flush` remembers what is already visible. Before the start nothing reaches the screen, so the first frame would be incomplete.
		if (this.active) {
			this.write(this.screen.flush(cursor));
		}
	}

	/** Reporting mouse movement without a pressed button. */
	setHoverReporting(isEnabled: boolean): void {
		if (isEnabled !== this.reportsHover) {
			this.reportsHover = isEnabled;
			this.write(isEnabled ? HOVER_ON : HOVER_OFF);
		}
	}

	/** Reporting that the user switched to another window. */
	setFocusReporting(isEnabled: boolean): void {
		if (isEnabled !== this.reportsFocus) {
			this.reportsFocus = isEnabled;
			this.write(isEnabled ? FOCUS_ON : FOCUS_OFF);
		}
	}

	/** Copies text to the clipboard of the user's computer, also over SSH (OSC 52). */
	copyToClipboard(text: string): void {
		this.write(`\x1b]52;c;${Buffer.from(text).toString('base64')}\x07`);
	}

	restore(): void {
		if (!this.active) {
			return;
		}
		this.write(this.leaveKeys + LEAVE);
		this.active = false;
		process.off('SIGWINCH', this.redraw);
		this.restoreConsole();
		clearTimeout(this.escapeTimer);
		clearImmediate(this.escapeFlush);
		this.input.setRawMode(false);
		this.input.pause();
	}

	/**
	 * The `resize` event of Node would not be enough. Two changes within a moment arrive as one signal, and when the second one brings back
	 * the previous size, Node sees no difference, although the terminal has already cut what was on the screen. Node reads the new size
	 * before this listener, because it started listening for the signal when `process.stdout` was created.
	 */
	private readonly redraw = (): void => {
		this.screen.resize(this.columns, this.rows);
		this.write('\x1b[0m\x1b[2J');
		this.onResize();
	};

	private write(data: string): void {
		if (this.active) {
			this.output.write(data);
		}
	}

	private receive(data: string): void {
		clearTimeout(this.escapeTimer);
		clearImmediate(this.escapeFlush);
		// After the short limit only the missing rest may join what we hold. Any other key would become a shortcut with Alt.
		if (this.decoder.isIncomplete && Date.now() - this.heldSince >= ESCAPE_TIMEOUT_MS && !this.decoder.isCompletedBy(data)) {
			this.dispatch(this.decoder.flush());
		}
		this.dispatch(this.decoder.feed(data));
		if (this.decoder.isIncomplete) {
			this.heldSince = Date.now();
			// Long drawing may delay reading past the limit. `setImmediate` lets us first receive the data that is already waiting.
			this.escapeTimer = setTimeout(
				() => {
					this.escapeFlush = setImmediate(() => this.dispatch(this.decoder.flush()));
				},
				this.decoder.holdsOnly(data) ? ESCAPE_TIMEOUT_MS : CUT_SEQUENCE_TIMEOUT_MS,
			);
		}
	}

	private dispatch(events: InputEvent[]): void {
		for (const event of events) {
			if (event.type === 'extendedKeys') {
				this.enableKeys(KITTY_KEYS_ON, KITTY_KEYS_OFF);
			}
			// Terminal.app prints this sequence on the screen instead of ignoring it.
			if (event.type === 'deviceAttributes' && this.env['TERM_PROGRAM'] !== 'Apple_Terminal') {
				this.enableKeys(XTERM_KEYS_ON, XTERM_KEYS_OFF);
			}
		}
		if (events.length) {
			this.onInput(events.map(event => (event.type === 'mouse' ? this.clickCounter.count(event) : event)));
		}
	}

	/** Turns on the first supported way of telling apart shortcuts such as `Ctrl+Shift+[`. */
	private enableKeys(on: string, off: string): void {
		if (this.leaveKeys) {
			return;
		}
		this.leaveKeys = off;
		this.write(on);
	}
}
