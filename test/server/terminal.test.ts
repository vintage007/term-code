import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, type ServerConnection } from '../../src/client/connection.js';
import { MAX_TERMINAL_INPUT_LENGTH, MAX_TERMINALS } from '../../src/shared/limits.js';
import type { TerminalEvent, TerminalLaunch } from '../../src/shared/protocol.js';

const WAIT_MS = 10_000;
let nextId = 1;

/** Powłoka uruchomiona przez protokół. */
class Shell {
	readonly id: number;
	output = '';
	last: TerminalEvent | undefined;
	private readonly listener: { dispose(): void };

	constructor(
		private readonly connection: ServerConnection,
		launch: Partial<Record<keyof TerminalLaunch, unknown>> = {},
	) {
		this.id = nextId++;
		const args = { id: this.id, cwd: undefined, columns: 80, rows: 24, ...launch } as TerminalLaunch;
		this.listener = connection.onTerminalEvent(
			'run',
			args,
		)(event => {
			this.last = event;
			if (event.type === 'data') {
				this.output += event.data;
				void connection.terminal('acknowledge', { id: this.id, characters: event.data.length });
			}
		});
	}

	type(data: string): Promise<void> {
		return this.connection.terminal('input', { id: this.id, data });
	}
	async until(condition: () => boolean): Promise<void> {
		const deadline = Date.now() + WAIT_MS;
		while (!condition()) {
			assert.ok(Date.now() < deadline, `Nie doczekano się zmiany: ${JSON.stringify(this.last)}\n${this.output.slice(-500)}`);
			await new Promise(resolve => setTimeout(resolve, 5));
		}
	}
	async untilOutput(text: string): Promise<void> {
		await this.until(() => this.output.includes(text));
	}
	close(): void {
		this.listener.dispose();
	}
}

const isRunning = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};

describe('terminal na serwerze', () => {
	let root: string, server: LocalServer, connection: ServerConnection;
	const variables = {
			SHELL: '/bin/sh',
			PS1: '$ ',
			TMUX: '/tmp/tmux',
			ITERM_PROFILE: 'x',
			TERM_PROGRAM: 'inny',
			VSCODE_X: 'x',
			MOJA: 'moja',
		},
		saved = { ...process.env };

	before(async () => {
		root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-term-')));
		// Serwer dziedziczy środowisko po kliencie, tak jak w programie.
		Object.assign(process.env, variables);
		server = await startLocalServer(path.resolve('out/server.mjs'), path.join(root, 'data'));
		connection = await connect({ ...server, pathCaseSensitive: true });
	});
	after(async () => {
		for (const name of Object.keys(variables)) {
			process.env[name] = saved[name];
			if (saved[name] === undefined) {
				Reflect.deleteProperty(process.env, name);
			}
		}
		connection.dispose();
		await server.stop();
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('uruchamia powłokę w katalogu i we własnym środowisku', async () => {
		const shell = new Shell(connection, { cwd: root });
		await shell.type('echo "<$PWD|$TERM|$COLORTERM|$TERM_PROGRAM|$TMUX|$ITERM_PROFILE|$VSCODE_X|$MOJA>"\r');
		await shell.untilOutput(`<${root}|xterm-256color|truecolor|term-code||||moja>`);
		shell.close();
	});

	it('zmienia rozmiar i zgłasza kod zakończenia', async () => {
		const shell = new Shell(connection);
		await shell.untilOutput('$ ');
		await connection.terminal('resize', { id: shell.id, columns: 123, rows: 45 });
		await shell.type('stty size\r');
		await shell.untilOutput('45 123');
		await shell.type('exit 7\r');
		await shell.until(() => shell.last?.type === 'exit');
		assert.deepEqual(shell.last, { type: 'exit', code: 7 });
		await shell.type('spóźnione');
	});

	it('kończy powłokę i program na pierwszym planie, gdy klient przestaje słuchać', async () => {
		const shell = new Shell(connection);
		await shell.type(`sh -c 'echo "<$PPID $$ >"; exec sleep 1000'\r`);
		await shell.until(() => /<\d+ \d+ >/.test(shell.output));
		const [, pid, child] = /<(\d+) (\d+) >/.exec(shell.output)!.map(Number);
		assert.ok(isRunning(pid!) && isRunning(child!));
		shell.close();
		await shell.until(() => !isRunning(pid!));
		await shell.until(() => !isRunning(child!));
	});

	it('wstrzymuje program, gdy klient nie nadąża', async () => {
		let received = 0;
		const id = nextId++;
		const listener = connection.onTerminalEvent('run', { id, cwd: undefined, columns: 80, rows: 24 })(event => {
			received += event.type === 'data' ? event.data.length : 0;
		});
		await connection.terminal('input', { id, data: 'yes dlugi-wiersz-tekstu\r' });
		let previous = -1;
		while (received !== previous || received < 50_000) {
			previous = received;
			await new Promise(resolve => setTimeout(resolve, 200));
		}
		assert.ok(received < 1_000_000, `odebrano ${received} znaków bez potwierdzenia`);
		await connection.terminal('acknowledge', { id, characters: received });
		while (received === previous) {
			await new Promise(resolve => setTimeout(resolve, 5));
		}
		listener.dispose();
	});

	for (const [name, launch, message] of [
		['względny katalog', { cwd: 'src' }, /Niepoprawne dane/],
		['katalog ze znakiem zerowym', { cwd: '/tmp\0' }, /Niepoprawne dane/],
		['nieistniejący katalog', { cwd: '/nie/ma/takiego' }, /does not exist/],
		['zerowy rozmiar', { columns: 0 }, /Niepoprawne dane/],
		['ogromny rozmiar', { rows: 1e9 }, /Niepoprawne dane/],
		['numer innego typu', { id: 'a' }, /Niepoprawne dane/],
	] as const) {
		it(`odmawia uruchomienia: ${name}`, async () => {
			const shell = new Shell(connection, launch);
			await shell.until(() => shell.last !== undefined);
			assert.ok(shell.last?.type === 'error');
			assert.match(shell.last.message, message);
			shell.close();
		});
	}

	it('odmawia drugiego terminala o tym samym numerze i więcej niż limit', async () => {
		const shells = Array.from({ length: MAX_TERMINALS }, () => new Shell(connection));
		await Promise.all(shells.map(shell => shell.untilOutput('$ ')));
		const same = new Shell(connection, { id: shells[0]!.id });
		await same.until(() => same.last?.type === 'error');
		const extra = new Shell(connection);
		await extra.until(() => extra.last?.type === 'error');
		assert.match((extra.last as { message: string }).message, /Only 20 terminals/);
		for (const shell of [same, extra, ...shells.slice(1)]) {
			shell.close();
		}
		await shells[0]!.type('echo dzia""la\r');
		await shells[0]!.untilOutput('dziala');
		shells[0]!.close();
	});

	it('odrzuca niepoprawne polecenia', async () => {
		const wrong = [
			['input', { id: 1, data: 'x'.repeat(MAX_TERMINAL_INPUT_LENGTH + 1) }],
			['input', { id: 1, data: 5 }],
			['resize', { id: 1, columns: -1, rows: 5 }],
			['acknowledge', { id: 1, characters: 'x' }],
			['inne', {}],
		] as unknown as Parameters<ServerConnection['terminal']>[];
		for (const args of wrong) {
			await assert.rejects(connection.terminal(...args), /Niepoprawn|Nieznane/);
		}
	});
});
