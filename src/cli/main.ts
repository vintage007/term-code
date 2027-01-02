import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { ActionLog } from '../client/actionLog.js';
import { connect, type ServerConnection } from '../client/connection.js';
import { Terminal } from '../client/terminal/terminal.js';
import { Workbench } from '../client/workbench/workbench.js';
import { cleanLogs, logEntry } from '../shared/log.js';
import { keybindingsFile, logDirectory, settingsFile } from '../shared/userData.js';
import { FileLogService, LogLevel, LogLevelToString, parseLogLevel } from '../upstream/log.js';
import { product, setUnexpectedErrorHandler } from '../upstream/remote.js';
import { startLocalServer } from './serverProcess.js';

const HELP = `Usage: term-code [options] [path]

Opens a folder or a file in the terminal. Without a path, opens the current folder.

Options:
  -v, --version       Print version
  -h, --help          Print usage
      --log <level>   Write a log: error, warn, info, debug or trace (default: off).
                      With trace the log also contains everything you type, including passwords typed in the terminal.

Environment:
  TERM_CODE_DATA_DIR   Directory for settings, logs and recovered files (default: ~/.term-code)
  TERM_CODE_LOG_DIR    Directory for logs (default: logs in the directory above)
  NO_COLOR             Disable colors
`;

const CONNECTION_RESET = 'ECONNRESET';
const EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: { version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' }, log: { type: 'string' } },
	});
	if (values.help) {
		process.stdout.write(HELP);
		return;
	}
	if (values.version) {
		process.stdout.write(`${product.version}\n${product.commit}\nBased on Code - OSS ${product.vscodeVersion}\n`);
		return;
	}
	const logLevel = values.log === undefined ? LogLevel.Off : parseLogLevel(values.log);
	if (positionals.length > 1) {
		throw new Error('Only one path can be opened');
	}
	if (!process.stdin.isTTY || !process.stdout.isTTY || process.env['TERM'] === 'dumb') {
		throw new Error('term-code needs an interactive terminal');
	}

	const dataDirectory = path.resolve(process.env['TERM_CODE_DATA_DIR'] ?? path.join(os.homedir(), product.dataFolderName));
	const logs = path.resolve(process.env['TERM_CODE_LOG_DIR'] ?? logDirectory(dataDirectory)),
		log = new FileLogService(logs, 'client', logLevel),
		target = path.resolve(positionals[0] ?? '.');
	if (logLevel === LogLevel.Off) {
		cleanLogs(logs);
	}
	const { stdout } = process,
		{ version, commit, vscodeVersion } = product;
	log.info(
		logEntry('client started', {
			...{ version, commit, vscodeVersion, node: process.version, platform: `${process.platform}-${process.arch}` },
			...{ pid: process.pid, columns: stdout.columns, rows: stdout.rows, target, level: LogLevelToString(logLevel) },
		}),
	);
	process.on('exit', code => log.info(logEntry('client stopped', { code })));
	const server = await startLocalServer(path.join(import.meta.dirname, 'server.mjs'), dataDirectory, {
		directory: logs,
		level: LogLevelToString(logLevel),
	}).catch(error => {
		log.error(error);
		throw error;
	});
	const terminal = new Terminal(process.stdin, process.stdout, process.env),
		actionLog = new ActionLog(log);
	const state: { connection?: ServerConnection; workbench?: Workbench; isStopping: boolean } = { isStopping: false };

	const stop = async (code: number, error?: Error): Promise<void> => {
		if (state.isStopping) {
			return;
		}
		state.isStopping = true;
		log.info(logEntry('client stopping', { code }));
		// The terminal first: if keeping the changes failed, the user is not left with a broken screen.
		terminal.restore();
		if (error) {
			log.error(error);
			console.error(error);
		}
		if (code) {
			await state.workbench?.preserveUnsaved().catch(() => undefined);
		}
		actionLog.quitting();
		// Otherwise the client would take the end of the server for a lost connection, and its log would show an error after every exit.
		state.connection?.dispose();
		await server.stop();
		process.exit(code);
	};
	for (const [signal, code] of Object.entries(EXIT_CODES)) {
		process.on(signal, () => void stop(code));
	}
	process.on('uncaughtException', error => void stop(1, error));
	process.on('unhandledRejection', reason => void stop(1, reason instanceof Error ? reason : new Error(String(reason))));
	process.on('exit', () => terminal.restore());
	setUnexpectedErrorHandler((error: unknown) => {
		if (error instanceof Error && 'code' in error && error.code === CONNECTION_RESET) {
			// The server was killed before it read everything. The window will say so in a moment, and the user can still copy the unsaved
			// changes, so this must not end the program. VS Code ignores only `EPIPE`, which also comes before the end of a connection.
			log.warn(logEntry('connection reset'));
			return;
		}
		void stop(1, error instanceof Error ? error : new Error(String(error)));
	});
	terminal.onLost = () => {
		log.warn('terminal lost');
		void stop(EXIT_CODES.SIGHUP);
	};
	terminal.onConsole = message => log.trace(message);

	try {
		const connection = (state.connection = await connect({ ...server, pathCaseSensitive: process.platform === 'linux' }, log));
		const userFiles = { settings: settingsFile(dataDirectory), keybindings: keybindingsFile(dataDirectory) };
		const workbench = (state.workbench = await Workbench.create(terminal, connection, userFiles, actionLog, () => void stop(0)));
		void server.exited.then(exit => {
			if (!state.isStopping) {
				log.error(logEntry('server exited', exit));
				workbench.serverStopped();
			}
		});
		terminal.start();
		if (log.failure) {
			workbench.notify('error', `The log is not being saved: ${log.failure}`);
		} else if (logLevel === LogLevel.Trace) {
			workbench.notify('info', `Everything you type is being saved in ${logs}`);
		}
		await workbench.open(target);
		await workbench.showRecoveredFiles();
	} catch (error) {
		// Quitting right after the start cancels what is still being loaded, and that is not a failure.
		if (!state.isStopping) {
			throw error;
		}
	}
}

main().catch(error => {
	console.error(`term-code: ${error.message}`);
	process.exit(1);
});
