/** Runs the finished program in a pseudoterminal and reads the screen the way the user sees it. */
import unicode11 from '@xterm/addon-unicode11';
import xterm from '@xterm/headless';
import { execFileSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import pty from 'node-pty';

/** With a margin for slow machines, e.g. a CI runner. A successful test does not wait for the limit to pass. */
const WAIT_MS = 15_000;
const POLL_MS = 5;
/**
 * A disk in memory, if the system has one. The program holds up keys for at most a second, and saving with `fsync` on the disk of a CI
 * runner sometimes took longer, so keys sent without waiting hit the previous state.
 */
const MEMORY_DISK = '/dev/shm';
const FIXTURES = fs.existsSync(MEMORY_DISK) ? MEMORY_DISK : os.tmpdir();
const FOLDER_DIGITS = 9;
/**
 * Only digits tell the folders of tests apart. The program shows the path on the screen, where tests look for words such as `raz`.
 * With the random letters of `mkdtemp` a folder was once called `tc-e2e-GrazoR`, and the test clicked the path instead of the text.
 */
export function createNumberedFolder(parent: string, prefix: string): string {
	const folder = path.join(fs.realpathSync(parent), `${prefix}${randomInt(10 ** (FOLDER_DIGITS - 1), 10 ** FOLDER_DIGITS)}`);
	// Without `recursive` it fails if the folder already exists, so two tests never share one.
	fs.mkdirSync(folder, { mode: 0o700 });
	return folder;
}
/** Usually the program from `out/`. The package test gives its launcher, and the image test the `docker run` command. */
const PACKAGED_PROGRAM = process.env['TERM_CODE_PROGRAM'];
export const PROGRAM: readonly string[] = PACKAGED_PROGRAM ? [PACKAGED_PROGRAM] : [process.execPath, path.resolve('out/cli.mjs')];
/** The program surrounds every frame with these codes, so that the terminal shows it as a whole. */
const FRAME_START = '\x1b[?2026h',
	FRAME_END = '\x1b[?2026l';

export const KEY = {
	enter: '\r',
	escape: '\x1b',
	up: '\x1b[A',
	down: '\x1b[B',
	right: '\x1b[C',
	left: '\x1b[D',
	home: '\x1b[H',
	end: '\x1b[F',
	tab: '\t',
	backspace: '\x7f',
	shiftTab: '\x1b[Z',
	f1: '\x1bOP',
	f3: '\x1bOR',
	shiftF3: '\x1b[1;2R',
	f2: '\x1bOQ',
	f6: '\x1b[17~',
	f7: '\x1b[18~',
	shiftF7: '\x1b[18;2~',
	f10: '\x1b[21~',
	saveAs: '\x1b[115;6u',
	alt: (letter: string): string => `\x1b${letter}`,
	nextTab: '\x1d',
	previousTab: '\x1b[91;5u',
	showExplorer: '\x1b[101;6u',
	findInFiles: '\x1b[102;6u',
	replaceInFiles: '\x1b[104;6u',
	queryDetails: '\x1b[106;6u',
	replaceResult: '\x1b[49;6u',
	ctrlAltEnter: '\x1b[13;7u',
	delete: '\x1b[3~',
	f4: '\x1bOS',
	ctrlJ: '\n',
	ctrlShiftJ: '\x1b[106;6u',
	ctrlShiftW: '\x1b[119;6u',
	ctrlBacktick: '\x1b[96;5u',
	newTerminal: '\x1b[96;6u',
	shiftF4: '\x1b[1;2S',
	ctrlDigit: (digit: number): string => `\x1b[${48 + digit};5u`,
	ctrl: (letter: string): string => String.fromCharCode(letter.charCodeAt(0) - 0x60),
	pageUp: '\x1b[91;6u',
	pageDown: '\x1b[93;6u',
	shiftRight: '\x1b[1;2C',
	shiftLeft: '\x1b[1;2D',
	ctrlShiftPageDown: '\x1b[6;6~',
	shiftDown: '\x1b[1;2B',
	ctrlHome: '\x1b[1;5H',
	ctrlEnd: '\x1b[1;5F',
	paste: (text: string): string => `\x1b[200~${text}\x1b[201~`,
};

interface Cell {
	readonly x: number;
	readonly y: number;
}
const mouse =
	(code: number, final: 'M' | 'm' = 'M') =>
	({ x, y }: Cell): string =>
		`\x1b[<${code};${x + 1};${y + 1}${final}`;
/** The mouse in the SGR notation, which the program turns on. Positions are counted from zero. */
export const MOUSE = {
	press: mouse(0),
	release: mouse(0, 'm'),
	drag: mouse(32),
	click: (cell: Cell): string => MOUSE.press(cell) + MOUSE.release(cell),
	doubleClick: (cell: Cell): string => MOUSE.click(cell).repeat(2),
	shiftClick: (cell: Cell): string => mouse(4)(cell) + mouse(4, 'm')(cell),
	altClick: (cell: Cell): string => mouse(8)(cell) + mouse(8, 'm')(cell),
	ctrlClick: (cell: Cell): string => mouse(16)(cell) + mouse(16, 'm')(cell),
	middleClick: (cell: Cell): string => mouse(1)(cell) + mouse(1, 'm')(cell),
	rightClick: (cell: Cell): string => mouse(2)(cell) + mouse(2, 'm')(cell),
	/** Drags from one place to another. */
	select: (from: Cell, to: Cell): string => MOUSE.press(from) + MOUSE.drag(to) + MOUSE.release(to),
	wheelUp: mouse(64),
	wheelDown: mouse(65),
	wheelRight: mouse(67),
	/** Movement without a pressed button. */
	hover: mouse(35),
};

export interface Fixture {
	readonly root: string;
	readonly work: string;
	readonly data: string;
	readonly file: (name: string) => string;
	readonly remove: () => void;
}

export function createFixture(files: Record<string, string | Buffer>): Fixture {
	const root = createNumberedFolder(FIXTURES, 'tc-e2e-'),
		work = path.join(root, 'projekt'),
		data = path.join(root, 'dane');
	fs.mkdirSync(work);
	const file = (name: string): string => path.join(work, name);
	for (const [name, content] of Object.entries(files)) {
		fs.mkdirSync(path.dirname(file(name)), { recursive: true });
		fs.writeFileSync(file(name), content);
	}
	return { root, work, data, file, remove: () => fs.rmSync(root, { recursive: true, force: true }) };
}

interface AppOptions {
	readonly cols?: number;
	readonly rows?: number;
	readonly env?: Record<string, string>;
	readonly knowsKittyKeys?: boolean;
	readonly command?: readonly string[];
}

/** The shortcuts and settings of this program's user. */
export const keybindingsFile = ({ data }: Fixture): string => path.join(data, 'User/keybindings.json');
export const settingsFile = ({ data }: Fixture): string => path.join(data, 'User/settings.json');

function writeUserFile(file: string, content: string): void {
	fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
	fs.writeFileSync(file, content);
}

export class App {
	/** Raw data sent to the terminal. */
	output = '';
	private readonly term: InstanceType<typeof xterm.Terminal>;
	private readonly child: pty.IPty;
	exitCode: number | undefined;
	private unparsedChunks = 0;

	constructor(
		fixture: Fixture,
		target: string,
		{ cols = 100, rows = 30, env = {}, knowsKittyKeys = false, command = PROGRAM }: AppOptions = {},
	) {
		this.term = new xterm.Terminal({ cols, rows, allowProposedApi: true });
		this.term.loadAddon(new unicode11.Unicode11Addon());
		this.term.unicode.activeVersion = '11';
		const runtime = path.join(fixture.root, 'r');
		fs.mkdirSync(runtime, { recursive: true, mode: 0o700 });
		this.child = pty.spawn(command[0]!, [...command.slice(1), target], {
			cols,
			rows,
			cwd: fixture.work,
			name: 'xterm-256color',
			env: {
				PATH: process.env['PATH']!,
				HOME: fixture.root,
				LANG: 'en_US.UTF-8',
				SHELL: '/bin/sh',
				PS1: '$ ',
				TERM: 'xterm-256color',
				COLORTERM: 'truecolor',
				TERM_CODE_DATA_DIR: fixture.data,
				XDG_RUNTIME_DIR: runtime,
				...env,
			},
		});
		this.child.onData(data => {
			this.output += data;
			this.unparsedChunks++;
			this.term.write(data, () => this.unparsedChunks--);
			if (knowsKittyKeys && data.includes('\x1b[?u')) {
				this.child.write('\x1b[?0u');
			}
		});
		this.term.onData(data => this.child.write(data));
		this.child.onExit(({ exitCode }) => {
			this.exitCode = exitCode;
		});
	}

	get pid(): number {
		return this.child.pid;
	}
	get serverPid(): number {
		const processes = execFileSync('ps', ['-axo', 'pid,ppid'], { encoding: 'utf8' }).split('\n');
		return processes.map(line => line.trim().split(/\s+/).map(Number)).find(([, parent]) => parent === this.child.pid)![0]!;
	}
	get isRestored(): boolean {
		const core = (
			this.term as unknown as { _core: { coreService: { isCursorHidden: boolean; decPrivateModes: { bracketedPasteMode: boolean } } } }
		)._core.coreService;
		return (
			this.term.buffer.active.type === 'normal' &&
			this.term.modes.mouseTrackingMode === 'none' &&
			!core.isCursorHidden &&
			!core.decPrivateModes.bracketedPasteMode
		);
	}
	get screen(): string[] {
		return Array.from(
			{ length: this.term.rows },
			(_, y) => this.term.buffer.active.getLine(this.term.buffer.active.viewportY + y)?.translateToString(true) ?? '',
		);
	}
	/** A pseudoterminal splits a frame into chunks. Until all of it arrives, the screen is a mix of the old and the new one. */
	private get isFrameComplete(): boolean {
		return !this.unparsedChunks && this.output.lastIndexOf(FRAME_END) >= this.output.lastIndexOf(FRAME_START);
	}
	get cursor(): { x: number; y: number } {
		return { x: this.term.buffer.active.cursorX, y: this.term.buffer.active.cursorY };
	}
	/** The line with the tabs and the side bar header, below the menu bar. */
	get tabs(): string {
		return this.screen[1]!;
	}
	get status(): string {
		return this.screen.at(-1)!;
	}
	/** The cell where the text starts, shifted by `dx`. */
	find(text: string, dx = 0): { x: number; y: number } {
		const y = this.screen.findIndex(line => line.includes(text));
		if (y < 0) {
			throw new Error(`Not on the screen: ${text}\n${this.screen.join('\n')}`);
		}
		return { x: this.screen[y]!.indexOf(text) + dx, y };
	}
	color(x: number, y: number): { fg: number; bg: number } {
		const cell = this.term.buffer.active.getLine(y)!.getCell(x)!;
		return { fg: cell.getFgColor(), bg: cell.getBgColor() };
	}

	isDim(x: number, y: number): boolean {
		return this.term.buffer.active.getLine(y)!.getCell(x)!.isDim() !== 0;
	}

	send(...input: string[]): void {
		this.child.write(input.join(''));
	}
	kill(signal: string): void {
		this.child.kill(signal);
	}
	get size(): { readonly cols: number; readonly rows: number } {
		return { cols: this.term.cols, rows: this.term.rows };
	}
	resize(cols: number, rows: number): void {
		this.term.resize(cols, rows);
		this.child.resize(cols, rows);
	}

	async until(what: string | RegExp | (() => boolean), description = String(what)): Promise<void> {
		const isMet =
			typeof what === 'function'
				? what
				: (): boolean => this.screen.some(line => (typeof what === 'string' ? line.includes(what) : what.test(line)));
		const deadline = Date.now() + WAIT_MS;
		while (!((this.isFrameComplete || this.exitCode !== undefined) && isMet())) {
			if (Date.now() > deadline) {
				throw new Error(`Timed out waiting for: ${description}\n${this.screen.join('\n')}`);
			}
			await new Promise(resolve => setTimeout(resolve, POLL_MS));
		}
	}

	/** Sends keys and waits for the effect. */
	async press(input: string, expected: string | RegExp | (() => boolean), description?: string): Promise<void> {
		this.send(input);
		await this.until(expected, description);
	}
	async exited(): Promise<void> {
		await this.until(() => this.exitCode !== undefined, 'end of the program');
	}
}

/** Successive texts sent to the clipboard through OSC 52. */
export const copied = (app: App): string[] =>
	[...app.output.matchAll(/\x1b\]52;c;([^\x07]*)\x07/g)].map(match => Buffer.from(match[1]!, 'base64').toString());

export async function withApp(
	files: Record<string, string | Buffer>,
	run: (app: App, fixture: Fixture) => Promise<void>,
	options: AppOptions & {
		target?: string;
		keybindings?: string;
		settings?: object | string;
		prepare?: (fixture: Fixture) => void;
		/** Variables with a path in the test folder. */
		envFor?: (fixture: Fixture) => Record<string, string>;
	} = {},
): Promise<void> {
	const fixture = createFixture(files);
	options.prepare?.(fixture);
	if (options.keybindings !== undefined) {
		writeUserFile(keybindingsFile(fixture), options.keybindings);
	}
	const { settings } = options;
	if (settings !== undefined) {
		writeUserFile(settingsFile(fixture), typeof settings === 'string' ? settings : JSON.stringify(settings));
	}
	const app = new App(fixture, options.target ?? '.', { ...options, env: { ...options.env, ...options.envFor?.(fixture) } });
	try {
		await run(app, fixture);
	} finally {
		if (app.exitCode === undefined) {
			app.kill('SIGKILL');
		}
		// The server exits by itself when the client is gone; the folder can be removed only after that.
		await new Promise(resolve => setTimeout(resolve, 100));
		fixture.remove();
	}
}
