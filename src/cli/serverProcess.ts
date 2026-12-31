import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_SOCKET_PATH_BYTES, SERVER_START_TIMEOUT_MS } from '../shared/limits.js';

export interface LocalServer {
	readonly socketPath: string;
	readonly token: string;
	/** Resolves when the server process exits. */
	readonly exited: Promise<ServerExit>;
	stop(): Promise<void>;
}

export interface ServerExit {
	readonly code: number | null;
	readonly signal: NodeJS.Signals | null;
	/** The end of what the server wrote to its error output. */
	readonly errors: string;
}

export interface ServerLogging {
	readonly directory: string;
	/** The name from VS Code, e.g. `trace`. */
	readonly level: string;
}

const MAX_ERROR_OUTPUT_LENGTH = 4_000;

/** Starts a server for one client: a private folder, a Unix socket and a one-time token. */
export async function startLocalServer(serverFile: string, dataDirectory: string, logging?: ServerLogging): Promise<LocalServer> {
	const directory = createRuntimeDirectory();
	const socketPath = path.join(directory, 's'),
		tokenFile = path.join(directory, 'token');
	const token = randomBytes(32).toString('hex');
	fs.writeFileSync(tokenFile, token, { mode: 0o600, flag: 'wx' });
	const cleanup = (): void => fs.rmSync(directory, { recursive: true, force: true });

	const args = [serverFile, '--socket-path', socketPath, '--connection-token-file', tokenFile, '--data-dir', dataDirectory];
	if (logging) {
		args.push('--logs-path', logging.directory, '--log', logging.level);
	}
	const child = spawn(process.execPath, args, { stdio: ['pipe', 'pipe', 'pipe'] });
	let errors = '';
	child.stderr.setEncoding('utf8').on('data', (data: string) => {
		errors = (errors + data).slice(-MAX_ERROR_OUTPUT_LENGTH);
	});
	const exited = new Promise<ServerExit>(resolve =>
		child.once('exit', (code, signal) => {
			cleanup();
			resolve({ code, signal, errors });
		}),
	);
	try {
		await whenReady(child, () => errors);
	} catch (error) {
		child.kill('SIGKILL');
		cleanup();
		throw error;
	}
	// The token was needed only while the server was starting.
	fs.rmSync(tokenFile, { force: true });
	return {
		socketPath,
		token,
		exited,
		stop: async () => {
			child.stdin.end();
			await exited;
		},
	};
}

function createRuntimeDirectory(): string {
	const candidates = [process.env['XDG_RUNTIME_DIR'], os.tmpdir(), '/tmp'].filter(base => base !== undefined);
	for (const base of candidates) {
		if (Buffer.byteLength(path.join(base, 'term-code-XXXXXX', 's')) > MAX_SOCKET_PATH_BYTES) {
			continue;
		}
		try {
			return fs.mkdtempSync(path.join(base, 'term-code-'));
		} catch {
			// The folder may not exist or be read-only; we try the next one.
		}
	}
	throw new Error(`Cannot create a private directory in: ${candidates.join(', ')}`);
}

function whenReady(child: ChildProcess, errors: () => string): Promise<void> {
	return new Promise((resolve, reject) => {
		let output = '';
		const timer = setTimeout(() => reject(new Error('The server did not start in time')), SERVER_START_TIMEOUT_MS);
		child.stdout!.setEncoding('utf8').on('data', (data: string) => {
			output += data;
			if (output.includes('READY\n')) {
				clearTimeout(timer);
				resolve();
			}
		});
		child.once('error', reject);
		child.once('exit', code => {
			clearTimeout(timer);
			reject(new Error(`The server stopped with code ${code}\n${errors()}`));
		});
	});
}
