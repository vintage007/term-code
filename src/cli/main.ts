import * as os from 'node:os';
import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { connect } from '../client/connection.js';
import { Terminal } from '../client/terminal/terminal.js';
import { Workbench } from '../client/workbench/workbench.js';
import { keybindingsFile, settingsFile } from '../shared/userData.js';
import { product } from '../upstream/remote.js';
import { startLocalServer } from './serverProcess.js';

const HELP = `Usage: term-code [options] [path]

Opens a folder or a file in the terminal. Without a path, opens the current folder.

Options:
  -v, --version   Print version
  -h, --help      Print usage

Environment:
  TERM_CODE_DATA_DIR   Directory for settings, logs and recovered files (default: ~/.term-code)
  NO_COLOR             Disable colors
`;

const EXIT_CODES = { SIGHUP: 129, SIGINT: 130, SIGTERM: 143 } as const;

async function main(): Promise<void> {
	const { values, positionals } = parseArgs({
		allowPositionals: true,
		options: { version: { type: 'boolean', short: 'v' }, help: { type: 'boolean', short: 'h' } },
	});
	if (values.help) {
		process.stdout.write(HELP);
		return;
	}
	if (values.version) {
		process.stdout.write(`${product.version}\n${product.commit}\nBased on Code - OSS ${product.vscodeVersion}\n`);
		return;
	}
	if (positionals.length > 1) {
		throw new Error('Only one path can be opened');
	}
	if (!process.stdin.isTTY || !process.stdout.isTTY || process.env['TERM'] === 'dumb') {
		throw new Error('term-code needs an interactive terminal');
	}

	const dataDirectory = path.resolve(process.env['TERM_CODE_DATA_DIR'] ?? path.join(os.homedir(), product.dataFolderName));
	const server = await startLocalServer(path.join(import.meta.dirname, 'server.mjs'), dataDirectory);
	const terminal = new Terminal(process.stdin, process.stdout, process.env);
	const state: { workbench?: Workbench; isStopping: boolean } = { isStopping: false };

	const stop = async (code: number, error?: Error): Promise<void> => {
		if (state.isStopping) {
			return;
		}
		state.isStopping = true;
		// Najpierw terminal: gdyby zachowanie zmian się nie udało, użytkownik nie zostanie z popsutym ekranem.
		terminal.restore();
		if (error) {
			console.error(error);
		}
		if (code) {
			await state.workbench?.preserveUnsaved().catch(() => undefined);
		}
		await server.stop();
		process.exit(code);
	};
	for (const [signal, code] of Object.entries(EXIT_CODES)) {
		process.on(signal, () => void stop(code));
	}
	process.on('uncaughtException', error => void stop(1, error));
	process.on('unhandledRejection', reason => void stop(1, reason instanceof Error ? reason : new Error(String(reason))));
	process.on('exit', () => terminal.restore());
	terminal.onLost = () => void stop(EXIT_CODES.SIGHUP);

	const connection = await connect({ ...server, pathCaseSensitive: process.platform === 'linux' });
	const userFiles = { settings: settingsFile(dataDirectory), keybindings: keybindingsFile(dataDirectory) };
	const workbench = (state.workbench = await Workbench.create(terminal, connection, userFiles, () => void stop(0)));
	void server.exited.then(() => {
		if (!state.isStopping) {
			workbench.serverStopped();
		}
	});
	terminal.start();
	await workbench.open(path.resolve(positionals[0] ?? '.'));
	await workbench.showRecoveredFiles();
}

main().catch(error => {
	console.error(`term-code: ${error.message}`);
	process.exit(1);
});
