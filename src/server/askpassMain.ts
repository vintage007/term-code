/**
 * Git and SSH run this program to ask for a password. It passes the question on to the term-code server and prints the answer. An exit code
 * other than zero means a refusal. The counterpart from VS Code (`askpass-main.ts`) passes the password through a file.
 */
import * as net from 'node:net';
import { text } from 'node:stream/consumers';
import { ASKPASS_VARIABLES, type AskpassRequest } from './askpassRequest.js';

const { [ASKPASS_VARIABLES.socket]: socketPath, [ASKPASS_VARIABLES.token]: token } = process.env;
if (!socketPath || !token) {
	throw new Error('Only Git from term-code runs this program');
}
const socket = net.createConnection({ path: socketPath }),
	request: AskpassRequest = { token, prompt: process.argv[2] ?? '' };
socket.write(`${JSON.stringify(request)}\n`);
const answer = await text(socket);
// No line ending means that the server closed the connection instead of answering.
if (answer.endsWith('\n')) {
	process.stdout.write(answer);
} else {
	process.exitCode = 1;
}
