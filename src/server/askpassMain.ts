/**
 * Git i SSH uruchamiają ten program, żeby zapytać o hasło. Przekazuje pytanie serwerowi term-code i wypisuje odpowiedź.
 * Kod wyjścia inny niż zero oznacza odmowę. Odpowiednik z VS Code (`askpass-main.ts`) przekazuje hasło przez plik.
 */
import * as net from 'node:net';
import { text } from 'node:stream/consumers';
import { ASKPASS_VARIABLES, type AskpassRequest } from './askpassRequest.js';

const { [ASKPASS_VARIABLES.socket]: socketPath, [ASKPASS_VARIABLES.token]: token } = process.env;
if (!socketPath || !token) {
	throw new Error('Ten program uruchamia tylko Git z term-code');
}
const socket = net.createConnection({ path: socketPath }),
	request: AskpassRequest = { token, prompt: process.argv[2] ?? '' };
socket.write(`${JSON.stringify(request)}\n`);
const answer = await text(socket);
// Bez końca wiersza serwer zamknął połączenie, zamiast odpowiedzieć.
if (answer.endsWith('\n')) {
	process.stdout.write(answer);
} else {
	process.exitCode = 1;
}
