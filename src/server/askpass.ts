import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as net from 'node:net';
import * as path from 'node:path';
import { GIT_PROMPT_TIMEOUT_MS, MAX_GIT_ANSWER_LENGTH, MAX_GIT_PROMPT_LENGTH } from '../shared/limits.js';
import type { GitPromptEvent } from '../shared/protocol.js';
import { Disposable, Emitter, toDisposable } from '../upstream/git.js';
import { ASKPASS_VARIABLES, type AskpassRequest } from './askpassRequest.js';

const TOKEN_BYTES = 32;
/** A character takes at most 6 bytes in JSON (`\u0000`), and the rest is the token and field names. */
const MAX_REQUEST_BYTES = MAX_GIT_PROMPT_LENGTH * 6 + 1_000;

/** A Git command that may ask the user. */
interface Session {
	/** The user refused to answer. */
	readonly refused: () => void;
	readonly prompts: Set<number>;
}

/**
 * Passes questions about passwords from Git and SSH on to the client. They have no access to the terminal, so they run `askpass.sh`, which
 * connects to a socket in the server's private folder. Corresponds to `askpass.ts` from the Git extension in VS Code.
 *
 * Only a running command knows the token, so another program of the user cannot display its own password question in the editor.
 */
export class Askpass extends Disposable {
	private readonly didChange = this._register(new Emitter<GitPromptEvent>({ onDidRemoveLastListener: () => this.refuseAll() }));
	readonly onDidChange = this.didChange.event;

	private readonly sessions = new Map<string, Session>();
	/** Questions that wait for an answer. */
	private readonly prompts = new Map<number, (answer: string | undefined) => void>();
	private lastPrompt = 0;
	private readonly server = net.createServer(socket => this.accept(socket));

	constructor(
		private readonly socketPath: string,
		/** The folder with `askpass.sh`, `askpass.mjs` and `ssh.sh`. */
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

	/** Lets a command ask as long as it is running. */
	open(refused: () => void): { readonly environment: NodeJS.ProcessEnv; readonly close: () => void } {
		const token = randomBytes(TOKEN_BYTES).toString('hex'),
			session: Session = { refused, prompts: new Set() },
			script = path.join(this.programs, 'askpass.sh');
		this.sessions.set(token, session);
		return {
			environment: {
				GIT_ASKPASS: script,
				SSH_ASKPASS: script,
				// Without this SSH asks this way only on a system with windows.
				SSH_ASKPASS_REQUIRE: 'force',
				// Git uses this program when the user has not set another one in the settings.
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

	/** Without `answer` this is a refusal. The question may no longer exist. */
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
		// The program may have been interrupted at any moment. Then nobody waits for the answer.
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
			// After a refusal Git and SSH would ask for the same thing again, e.g. SSH three times.
			if (this.sessions.delete(token)) {
				session.refused();
			}
		};
		this.prompts.set(id, answer => (answer === undefined ? refuse() : settle(answer)));
		session.prompts.add(id);
		// SSH stops this program when the answer is no longer needed, e.g. after a hardware key is touched.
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

/** A line ending would start another answer, which Git does not expect. */
export const isAnswer = (value: unknown): value is string =>
	typeof value === 'string' && value.length <= MAX_GIT_ANSWER_LENGTH && !/[\r\n\0]/.test(value);
