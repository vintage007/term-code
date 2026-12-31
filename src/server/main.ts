/**
 * The term-code server: the VS Code server on a Unix socket. The client starts it, and the end of its input means that the client is gone.
 */
import * as fs from 'node:fs';
import * as http from 'node:http';
import { Socket } from 'node:net';
import { parseArgs } from 'node:util';
import { SERVER_SHUTDOWN_TIMEOUT_MS } from '../shared/limits.js';
import { userDirectory } from '../shared/userData.js';
import { createServer } from '../upstream/agentServer.js';
import type { ServerParsedArgs } from '../upstream/server.js';
import { whenWritesSettled } from './services.js';

const { values } = parseArgs({
	options: {
		'socket-path': { type: 'string' },
		'connection-token-file': { type: 'string' },
		'data-dir': { type: 'string' },
		'logs-path': { type: 'string' },
		log: { type: 'string' },
	},
});
const socketPath = required('socket-path'),
	tokenFile = required('connection-token-file'),
	dataDirectory = required('data-dir');

function required(name: keyof typeof values): string {
	const value = values[name];
	if (!value) {
		console.error(`Missing argument --${name}`);
		process.exit(2);
	}
	return value;
}

for (const directory of [dataDirectory, userDirectory(dataDirectory)]) {
	fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
}

// The other fields are switches of the VS Code command line that we do not use.
const args = {
	_: [],
	'socket-path': socketPath,
	'connection-token-file': tokenFile,
	'server-data-dir': dataDirectory,
	'user-data-dir': dataDirectory,
	log: values.log === undefined ? undefined : [values.log],
	logsPath: values['logs-path'],
} as unknown as ServerParsedArgs;
const api = await createServer(socketPath, args, dataDirectory);

const server = http.createServer((request, response) => void api.handleRequest(request, response));
server.on('upgrade', (request, socket) => {
	if (socket instanceof Socket) {
		api.handleUpgrade(request, socket);
	}
});
server.on('error', error => {
	console.error(error.message);
	process.exit(1);
});
server.listen(socketPath, () => {
	fs.chmodSync(socketPath, 0o600);
	process.stdout.write('READY\n');
});

let stopping = false;
async function stop(): Promise<void> {
	if (stopping) {
		return;
	}
	stopping = true;
	server.close();
	await Promise.race([whenWritesSettled(), new Promise(resolve => setTimeout(resolve, SERVER_SHUTDOWN_TIMEOUT_MS))]);
	api.dispose();
	process.exit(0);
}
process.stdin
	.on('end', () => void stop())
	.on('error', () => void stop())
	.resume();
// On system shutdown the client and the server get SIGTERM at once. The client must have time to keep unsaved changes.
process.on('SIGTERM', () => setTimeout(() => void stop(), SERVER_SHUTDOWN_TIMEOUT_MS));
// A dropped SSH connection sends SIGHUP to the whole group. The server ends only when the client has had time to keep unsaved changes.
process.on('SIGHUP', () => undefined);
process.on('SIGINT', () => undefined);
