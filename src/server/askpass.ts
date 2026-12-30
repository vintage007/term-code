import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as path from 'node:path';
import { GIT_PROMPT_TIMEOUT_MS, MAX_GIT_ANSWER_LENGTH, MAX_GIT_PROMPT_LENGTH } from '../shared/limits.js';
import type { GitPromptEvent } from '../shared/protocol.js';
import { Disposable, Emitter, toDisposable } from '../upstream/git.js';
import { ASKPASS_VARIABLES, type AskpassRequest } from './askpassRequest.js';

const TOKEN_BYTES = 32;
/** Znak zajmuje w JSON najwyżej 6 bajtów (`\u0000`), a reszta to token i nazwy pól. */
const MAX_REQUEST_BYTES = MAX_GIT_PROMPT_LENGTH * 6 + 1_000;

/** Polecenie Gita, które może pytać użytkownika. */
interface Session {
	/** Użytkownik odmówił odpowiedzi. */
	readonly refused: () => void;
	readonly prompts: Set<number>;
}

/**
 * Przekazuje klientowi pytania Gita i SSH o hasła. Nie mają one dostępu do terminala, więc uruchamiają `askpass.sh`, a ten
 * łączy się z gniazdem w prywatnym katalogu serwera. Odpowiada `askpass.ts` z rozszerzenia Git w VS Code.
 *
 * Token zna tylko trwające polecenie, więc inny program użytkownika nie wyświetli w edytorze własnego pytania o hasło.
 */
export class Askpass extends Disposable {
	private readonly didChange = this._register(new Emitter<GitPromptEvent>({ onDidRemoveLastListener: () => this.refuseAll() }));
	readonly onDidChange = this.didChange.event;

	private readonly sessions = new Map<string, Session>();
	/** Pytania, które czekają na odpowiedź. */
	private readonly prompts = new Map<number, (answer: string | undefined) => void>();
	private lastPrompt = 0;
	private readonly server = net.createServer(socket => this.accept(socket));

	constructor(
		private readonly socketPath: string,
		/** Katalog z `askpass.sh`, `askpass.mjs` i `ssh.sh`. */
		private readonly programs: string,
	) {
		super();
		this._register(
			toDisposable(() => {
				this.refuseAll();
				this.server.close();
			}),
		);
	}

	async listen(): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			this.server.once('error', reject).listen(this.socketPath, resolve);
		});
		await fs.chmod(this.socketPath, 0o600);
	}

	/** Pozwala poleceniu pytać, dopóki trwa. */
	open(refused: () => void): { readonly environment: NodeJS.ProcessEnv; readonly close: () => void } {
		const token = randomBytes(TOKEN_BYTES).toString('hex'),
			session: Session = { refused, prompts: new Set() },
			script = path.join(this.programs, 'askpass.sh');
		this.sessions.set(token, session);
		return {
			environment: {
				GIT_ASKPASS: script,
				SSH_ASKPASS: script,
				// Bez tego SSH pyta w ten sposób tylko w systemie z oknami.
				SSH_ASKPASS_REQUIRE: 'force',
				// Git używa tego programu, gdy użytkownik nie wskazał innego w ustawieniach.
				GIT_SSH: process.env['GIT_SSH'] ?? path.join(this.programs, 'ssh.sh'),
				[ASKPASS_VARIABLES.node]: process.execPath,
				[ASKPASS_VARIABLES.main]: path.join(this.programs, 'askpass.mjs'),
				[ASKPASS_VARIABLES.socket]: this.socketPath,
				[ASKPASS_VARIABLES.token]: token,
			},
			close: () => {
				this.sessions.delete(token);
				session.prompts.forEach(id => this.prompts.get(id)?.(undefined));
			},
		};
	}

	/** Bez `answer` jest to odmowa. Pytania mogło już nie być. */
	answer(id: number, answer: string | undefined): void {
		this.prompts.get(id)?.(answer);
	}

	private refuseAll(): void {
		for (const answer of [...this.prompts.values()]) {
			answer(undefined);
		}
	}

	private accept(socket: net.Socket): void {
		let received = '';
		// Program mógł zostać przerwany w dowolnej chwili. Nikt nie czeka wtedy na odpowiedź.
		socket.on('error', () => socket.destroy());
		socket.setTimeout(GIT_PROMPT_TIMEOUT_MS, () => socket.destroy());
		const onData = (data: string): void => {
			received += data;
			const end = received.indexOf('\n');
			if (end >= 0) {
				socket.off('data', onData).setTimeout(0);
				this.ask(socket, received.slice(0, end));
			} else if (received.length > MAX_REQUEST_BYTES) {
				socket.destroy();
			}
		};
		socket.setEncoding('utf8').on('data', onData);
	}

	private ask(socket: net.Socket, line: string): void {
		const request = parseRequest(line),
			token = request?.token ?? '',
			session = this.sessions.get(token);
		if (!request || !session) {
			socket.destroy();
			return;
		}
		const id = ++this.lastPrompt;
		const settle = (answer: string | undefined): void => {
			if (!this.prompts.delete(id)) {
				return;
			}
			session.prompts.delete(id);
			this.didChange.fire({ type: 'end', id });
			if (answer === undefined) {
				socket.destroy();
			} else {
				socket.end(`${answer}\n`);
			}
		};
		const refuse = (): void => {
			settle(undefined);
			// Po odmowie Git i SSH pytałyby jeszcze o to samo, np. SSH trzy razy.
			if (this.sessions.delete(token)) {
				session.refused();
			}
		};
		this.prompts.set(id, answer => (answer === undefined ? refuse() : settle(answer)));
		session.prompts.add(id);
		// SSH przerywa ten program, gdy odpowiedź przestała być potrzebna, np. po dotknięciu klucza sprzętowego.
		socket.once('close', () => settle(undefined)).resume();
		if (this.didChange.hasListeners()) {
			this.didChange.fire({ type: 'ask', id, text: request.prompt });
		} else {
			refuse();
		}
	}
}

function parseRequest(line: string): AskpassRequest | undefined {
	let request: unknown;
	try {
		request = JSON.parse(line);
	} catch {
		return undefined;
	}
	const { token, prompt } = (request ?? {}) as { token?: unknown; prompt?: unknown };
	return typeof token === 'string' && typeof prompt === 'string' && prompt.length <= MAX_GIT_PROMPT_LENGTH ? { token, prompt } : undefined;
}

/** Koniec wiersza zacząłby następną odpowiedź, której Git nie oczekuje. */
export const isAnswer = (value: unknown): value is string =>
	typeof value === 'string' && value.length <= MAX_GIT_ANSWER_LENGTH && !/[\r\n\0]/.test(value);
