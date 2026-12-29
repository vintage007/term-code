import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { MAX_SOCKET_PATH_BYTES, SERVER_START_TIMEOUT_MS } from '../shared/limits.js';

export interface LocalServer {
	readonly socketPath: string;
	readonly token: string;
	/** Spełnia się, gdy proces serwera się zakończy. */
	readonly exited: Promise<void>;
	stop(): Promise<void>;
}

/** Uruchamia serwer dla jednego klienta: prywatny katalog, gniazdo Unix i jednorazowy token. */
export async function startLocalServer(serverFile: string, dataDirectory: string): Promise<LocalServer> {
	const directory = createRuntimeDirectory();
	const socketPath = path.join(directory, 's'),
		tokenFile = path.join(directory, 'token');
	const token = randomBytes(32).toString('hex');
	fs.writeFileSync(tokenFile, token, { mode: 0o600, flag: 'wx' });
	const cleanup = (): void => fs.rmSync(directory, { recursive: true, force: true });

	const child = spawn(
		process.execPath,
		[serverFile, '--socket-path', socketPath, '--connection-token-file', tokenFile, '--data-dir', dataDirectory],
		{ stdio: ['pipe', 'pipe', 'pipe'] },
	);
	const exited = new Promise<void>(resolve =>
		child.once('exit', () => {
			cleanup();
			resolve();
		}),
	);
	try {
		await whenReady(child);
	} catch (error) {
		child.kill('SIGKILL');
		cleanup();
		throw error;
	}
	// Token był potrzebny tylko przy starcie serwera.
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
			// Katalog może nie istnieć albo być tylko do odczytu; próbujemy następnego.
		}
	}
	throw new Error(`Cannot create a private directory in: ${candidates.join(', ')}`);
}

function whenReady(child: ChildProcess): Promise<void> {
	return new Promise((resolve, reject) => {
		let output = '',
			errors = '';
		const timer = setTimeout(() => reject(new Error('The server did not start in time')), SERVER_START_TIMEOUT_MS);
		child.stdout!.setEncoding('utf8').on('data', (data: string) => {
			output += data;
			if (output.includes('READY\n')) {
				clearTimeout(timer);
				resolve();
			}
		});
		child.stderr!.setEncoding('utf8').on('data', (data: string) => {
			errors = (errors + data).slice(-4000);
		});
		child.once('error', reject);
		child.once('exit', code => {
			clearTimeout(timer);
			reject(new Error(`The server stopped with code ${code}\n${errors}`));
		});
	});
}
