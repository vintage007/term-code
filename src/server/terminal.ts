import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_TERMINAL_INPUT_LENGTH, MAX_TERMINAL_SIDE, MAX_TERMINALS } from '../shared/limits.js';
import { logEntry } from '../shared/log.js';
import type { TerminalEvent, TerminalLaunch } from '../shared/protocol.js';
import {
	DisposableStore,
	Emitter,
	getSystemShell,
	isMacintosh,
	OS,
	ProcessPropertyType,
	sanitizeProcessEnvironment,
	TerminalDataBufferer,
	TerminalProcess,
	type Event,
	type ILogService,
	type IProductService,
	type IServerChannel,
	type ITerminalProcessOptions,
} from '../upstream/terminal.js';

/** Shell integration changes the shell's startup files; the program does not use it. */
const OPTIONS: ITerminalProcessOptions = {
	shellIntegration: { enabled: false, suggestEnabled: false, nonce: '' },
	windowsUseConptyDll: false,
	environmentVariableCollections: undefined,
	workspaceFolder: undefined,
	isScreenReaderOptimized: false,
};
/** They describe the user's terminal, and the shell runs in ours. */
const HOST_TERMINAL_VARIABLES =
	/^(TMUX|TMUX_PANE|STY|WINDOW|TERM_SESSION_ID|WINDOWID|VTE_VERSION|LC_TERMINAL|LC_TERMINAL_VERSION|COLORFGBG|NO_COLOR|(ITERM|KITTY|WEZTERM|GHOSTTY|TERM_CODE|TERM_PROGRAM)_.*|TERM_PROGRAM)$/;
/** On macOS these shells read the user's settings only as login shells. */
const LOGIN_SHELLS = new Set(['bash', 'zsh']);

/** The terminals of one client. Each runs as long as the client listens to its events. */
export class TerminalChannel implements IServerChannel<unknown> {
	private readonly terminals = new Map<number, Promise<TerminalProcess>>();

	constructor(
		private readonly log: ILogService,
		private readonly product: IProductService,
	) {}

	async call<T>(_context: unknown, command: string, argument?: unknown): Promise<T> {
		const { id, data, columns, rows, characters } = (argument ?? {}) as Record<string, unknown>;
		switch (command) {
			case 'input':
				if (typeof data !== 'string' || data.length > MAX_TERMINAL_INPUT_LENGTH) {
					throw new Error('Invalid data for the terminal');
				}
				(await this.started(id))?.input(data);
				break;
			case 'resize':
				if (!isSide(columns) || !isSide(rows)) {
					throw new Error('Invalid terminal size');
				}
				(await this.started(id))?.resize(columns, rows);
				break;
			case 'acknowledge':
				if (!Number.isInteger(characters) || Number(characters) < 0) {
					throw new Error('Invalid confirmation');
				}
				(await this.started(id))?.acknowledgeDataEvent(Number(characters));
				break;
			default:
				throw new Error(`Unknown command ${command}`);
		}
		return undefined as T;
	}

	/**
	 * Waits for the shell to start, so as not to lose characters typed right after the terminal opened. The order of commands is kept.
	 * There is no result when the shell has already ended and the client does not know it yet.
	 */
	private async started(id: unknown): Promise<TerminalProcess | undefined> {
		return this.terminals.get(id as number)?.catch(() => undefined);
	}

	listen<T>(_context: unknown, event: string, argument?: unknown): Event<T> {
		const resources = new DisposableStore();
		// A refusal is also an event, because the protocol does not pass an exception from this method on to the client.
		const emitter = new Emitter<TerminalEvent>({
			onDidAddFirstListener: () => {
				const fire = (value: TerminalEvent): void => emitter.fire(value);
				this.run(event, argument, resources, fire).catch(error => fire({ type: 'error', message: error.message }));
			},
			onDidRemoveLastListener: () => resources.dispose(),
		});
		return emitter.event as Event<T>;
	}

	private async run(event: string, argument: unknown, resources: DisposableStore, report: (event: TerminalEvent) => void): Promise<void> {
		if (event !== 'run') {
			throw new Error(`Unknown event ${event}`);
		}
		const launch = parseLaunch(argument),
			{ id } = launch;
		if (this.terminals.has(id)) {
			throw new Error('This terminal is already running');
		}
		if (this.terminals.size >= MAX_TERMINALS) {
			throw new Error(`Only ${MAX_TERMINALS} terminals can be open at the same time`);
		}
		const starting = this.start(launch, resources, report);
		this.terminals.set(id, starting);
		resources.add({
			dispose: () => {
				if (this.terminals.delete(id)) {
					this.log.info(logEntry('terminal closed', { id }));
				}
			},
		});
		try {
			await starting;
		} catch (error) {
			this.terminals.delete(id);
			throw error;
		}
	}

	private async start(
		{ id, cwd = os.homedir(), columns, rows }: TerminalLaunch,
		resources: DisposableStore,
		report: (event: TerminalEvent) => void,
	): Promise<TerminalProcess> {
		const environment = createEnvironment(this.product.version),
			executable = await getSystemShell(OS, environment);
		const args = isMacintosh && LOGIN_SHELLS.has(path.basename(executable)) ? ['-l'] : [];
		const terminal = new TerminalProcess(
			{ executable, args },
			cwd,
			columns,
			rows,
			environment,
			environment,
			OPTIONS,
			this.log,
			this.product,
		);
		const buffer = new TerminalDataBufferer((_, data) => report({ type: 'data', data }));
		// When the client has already stopped listening, `add` releases the resource right away, so the shell will not start.
		resources.add({ dispose: () => terminal.shutdown(true) });
		resources.add(buffer.startBuffering(id, terminal.onProcessData));
		resources.add(
			terminal.onDidChangeProperty(({ type, value }) => {
				if (type === ProcessPropertyType.Title && typeof value === 'string') {
					report({ type: 'title', title: value });
				}
			}),
		);
		resources.add(
			terminal.onProcessExit(code => {
				buffer.flushBuffer(id);
				this.terminals.delete(id);
				this.log.info(logEntry('terminal exited', { id, code }));
				report({ type: 'exit', code });
			}),
		);
		const failure = await terminal.start();
		if (failure && 'message' in failure) {
			this.log.warn(logEntry('terminal failed', { id, shell: executable, cwd, error: failure.message }));
			throw new Error(failure.message);
		}
		this.log.info(logEntry('terminal started', { id, shell: executable, cwd, columns, rows }));
		return terminal;
	}
}

function createEnvironment(version: string): Record<string, string> {
	const environment = Object.fromEntries(
		Object.entries(process.env).filter(
			(entry): entry is [string, string] => entry[1] !== undefined && !HOST_TERMINAL_VARIABLES.test(entry[0]),
		),
	);
	sanitizeProcessEnvironment(environment);
	return { ...environment, TERM: 'xterm-256color', COLORTERM: 'truecolor', TERM_PROGRAM: 'term-code', TERM_PROGRAM_VERSION: version };
}

function parseLaunch(argument: unknown): TerminalLaunch {
	const { id, cwd, columns, rows } = (argument ?? {}) as Partial<Record<keyof TerminalLaunch, unknown>>;
	const isFolder = cwd === undefined || (typeof cwd === 'string' && path.isAbsolute(cwd) && !cwd.includes('\0'));
	if (!Number.isSafeInteger(id) || !isFolder || !isSide(columns) || !isSide(rows)) {
		throw new Error('Invalid terminal data');
	}
	return { id: id as number, cwd, columns, rows };
}

const isSide = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= MAX_TERMINAL_SIDE;
