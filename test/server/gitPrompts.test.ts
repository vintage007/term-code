import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import type { GitPromptEvent } from '../../src/shared/protocol.js';
import { createScript } from '../gitRepository.js';
import { serveRepository, type HttpRepository } from '../httpRepository.js';
import { isRunning } from '../isRunning.js';
import { GitServer, type Workspace } from './gitHarness.js';

describe('questions from Git and SSH', () => {
	let server: GitServer, work: Workspace;
	/** The events that the client got, and what it answers them with. */
	let events: GitPromptEvent[], answers: (string | undefined)[], listener: { dispose(): void };
	const questions = (): string[] => events.flatMap(event => (event.type === 'ask' ? [event.text] : []));
	const listen = (respond = true): void => {
		listener = server.connection.onGitEvent(
			'prompt',
			undefined,
		)(event => {
			events.push(event);
			if (event.type === 'ask' && respond) {
				void server.connection.git('answer', { id: event.id, answer: answers.shift() });
			}
		});
	};
	const fetch = (): Promise<void> => work.run('fetch', { remote: undefined, all: false });
	const isRefusal = (error: Error): boolean => error.name === 'Canceled';

	/** The program that Git finds under the name `ssh` when the settings do not name another. */
	const systemSsh = createScript('ssh', '[ "$1" = -G ] && exit 0\n"$SSH_ASKPASS" "DISPLAY=$DISPLAY"\nexit 255');

	before(async () => {
		const { PATH: previousPath, DISPLAY: display } = process.env;
		process.env['PATH'] = `${systemSsh.folder}${path.delimiter}${previousPath}`;
		delete process.env['DISPLAY'];
		server = await GitServer.start();
		process.env['PATH'] = previousPath;
		if (display !== undefined) {
			process.env['DISPLAY'] = display;
		}
	});
	after(async () => {
		await server.stop();
		systemSsh.remove();
	});
	beforeEach(async () => {
		work = await server.create();
		events = [];
		answers = [];
		listen();
	});
	afterEach(() => listener.dispose());

	describe('HTTPS', () => {
		let remote: HttpRepository;
		beforeEach(async () => {
			remote = await serveRepository(work.addRemote(), { user: 'ja', password: 'tajne $(hasło) "ą"' });
			work.repository.git('remote', 'set-url', 'origin', remote.url);
		});
		afterEach(() => remote.close());

		it('passes on the login and password unchanged', async () => {
			answers = ['ja', 'tajne $(hasło) "ą"'];
			await fetch();
			const { host } = new URL(remote.url);
			assert.deepEqual(questions(), [`Username for 'http://${host}': `, `Password for 'http://ja@${host}': `]);
			assert.equal(events.filter(({ type }) => type === 'end').length, 2);
		});

		it('after a wrong password says that it failed', async () => {
			answers = ['ja', 'złe'];
			await assert.rejects(fetch(), /Authentication failed/);
		});

		it('a refusal stops the command and is not an error', async () => {
			answers = [undefined];
			await assert.rejects(fetch(), isRefusal);
			assert.equal(questions().length, 1);
		});

		it('when nobody listens, refuses right away', async () => {
			listener.dispose();
			await assert.rejects(fetch(), isRefusal);
		});

		it('a client disconnecting during a question is a refusal too', async () => {
			listener.dispose();
			listen(false);
			const refused = assert.rejects(fetch(), isRefusal);
			while (!questions().length) {
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			listener.dispose();
			await refused;
		});

		it('waiting for an answer does not hold up other changes', async () => {
			listener.dispose();
			listen(false);
			const refused = assert.rejects(fetch(), isRefusal);
			work.repository.write('a.txt', 'zmiana\n');
			await work.run('stage', { paths: ['a.txt'] });
			assert.deepEqual(work.repository.status(), ['M  a.txt']);
			while (!questions().length) {
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			await server.connection.git('answer', { id: events[0]!.id, answer: undefined });
			await refused;
		});
	});

	describe('SSH', () => {
		/** Pretends to be SSH: asks questions, saves the answers and connects to a repository on the same disk. */
		const useSsh = (script: string): (() => string) => {
			const remote = work.addRemote(),
				ssh = createScript(
					'ssh',
					`out="$0.odpowiedzi"\nask() { "$SSH_ASKPASS" "$1" >> "$out" || exit 255; }\n${script}\nexec git-upload-pack '${remote}'`,
				);
			work.repository.git('config', 'core.sshCommand', ssh.file);
			work.repository.git('config', 'ssh.variant', 'ssh');
			work.repository.git('remote', 'set-url', 'origin', 'git@serwer.example:x.git');
			scripts.push(ssh.remove);
			return () => fs.readFileSync(`${ssh.file}.odpowiedzi`, 'utf8');
		};
		const scripts: (() => void)[] = [];
		afterEach(() => scripts.splice(0).forEach(remove => remove()));

		it('passes on a question of several lines and the answers', async () => {
			const read = useSsh(
				`test "$SSH_ASKPASS_REQUIRE" = force || exit 1\nask "The authenticity of host 'x' can't be established.\nAre you sure (yes/no)? "\nask "Enter passphrase for key '/a b/id': "`,
			);
			answers = ['yes', ''];
			await fetch();
			assert.deepEqual(questions(), [
				"The authenticity of host 'x' can't be established.\nAre you sure (yes/no)? ",
				"Enter passphrase for key '/a b/id': ",
			]);
			assert.equal(read(), 'yes\n\n', 'an empty answer is not a refusal');
		});

		it('an old SSH version also asks on a system without windows, and hooks do not see the changed variable', async () => {
			work.repository.git('remote', 'add', 'origin', 'git@serwer.example:x.git');
			answers = ['x'];
			await assert.rejects(fetch(), /Git: Could not read from remote repository/);
			assert.deepEqual(questions(), ['DISPLAY=:']);
			const hook = createScript('pre-commit', 'test -z "$DISPLAY"');
			scripts.push(hook.remove);
			work.repository.git('config', 'core.hooksPath', hook.folder);
			work.repository.write('a.txt', 'zmiana\n');
			await work.run('commit', { message: 'x', all: true });
		});

		it('after a refusal does not ask a second time', async () => {
			useSsh('ask pierwsze & wait $!; "$SSH_ASKPASS" drugie; exit 255');
			await assert.rejects(fetch(), isRefusal);
			assert.deepEqual(questions(), ['pierwsze']);
		});

		it('a refusal also stops SSH, which may be waiting for a hardware key', async () => {
			useSsh('echo $$ > "$0.pid"\n"$SSH_ASKPASS" "Confirm user presence"\nexec sleep 60');
			const command = work.repository.git('config', 'core.sshCommand').trim();
			await assert.rejects(fetch(), isRefusal);
			const pid = Number(fs.readFileSync(`${command}.pid`, 'utf8')),
				deadline = Date.now() + 5_000;
			while (isRunning(pid)) {
				assert.ok(Date.now() < deadline, 'SSH is still running');
				await new Promise(resolve => setTimeout(resolve, 5));
			}
		});

		it('closes a question when the answer is no longer needed', async () => {
			listener.dispose();
			listen(false);
			// SSH stops the asking program after a hardware key is touched.
			useSsh('mkfifo "$0.fifo"\n"$SSH_ASKPASS" "Confirm user presence" &\nread x < "$0.fifo"\nkill $!\nwait');
			const command = work.repository.git('config', 'core.sshCommand').trim(),
				done = fetch();
			while (!questions().length) {
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			fs.writeFileSync(`${command}.fifo`, 'x\n');
			await done;
			assert.deepEqual(
				events.map(({ type }) => type),
				['ask', 'end'],
			);
		});
	});

	it('checking the state never asks', async () => {
		const trap = createScript('pulapka', 'env | grep -c ASKPASS > "$0.wynik"');
		try {
			work.repository.git('config', 'core.fsmonitor', trap.file);
			await work.run('status', {});
			assert.equal(fs.readFileSync(`${trap.file}.wynik`, 'utf8').trim(), '0');
		} finally {
			trap.remove();
		}
	});

	describe('socket', () => {
		const socketPath = (): string => path.join(path.dirname(server.server.socketPath), 'a');
		/** Sends data and returns the answer; an empty one means a closed connection. */
		const send = async (data: string, end = false): Promise<string> => {
			const socket = net.createConnection({ path: socketPath() });
			let received = '';
			// The server may close the connection before it reads everything.
			socket
				.setEncoding('utf8')
				.on('data', (chunk: string) => (received += chunk))
				.on('error', () => undefined);
			socket.write(data);
			if (end) {
				socket.end();
			}
			await new Promise(resolve => socket.on('close', resolve));
			return received;
		};
		const request = (token: string): string => `${JSON.stringify({ token, prompt: 'Hasło?' })}\n`;

		it('is accessible only to the user', () => {
			assert.equal(fs.statSync(socketPath()).mode & 0o777, 0o600);
			assert.equal(fs.statSync(path.dirname(socketPath())).mode & 0o777, 0o700);
		});

		const cases: [string, string, boolean?][] = [
			['without a token', '{"prompt":"Hasło?"}\n'],
			['with an empty token', request('')],
			['with a wrong token', request('0'.repeat(64))],
			['with a name from the object prototype', request('constructor')],
			['that is empty', '\n'],
			['that is truncated', '{"token":"x"', true],
			['that is not an object', 'null\n'],
			['larger than the limit', 'x'.repeat(200_000)],
		];
		for (const [name, data, end] of cases) {
			it(`rejects a question ${name}`, async () => {
				assert.equal(await send(data, end), '');
				assert.deepEqual(events, []);
			});
		}

		it('a token works only during a command, and a question that is too long is not shown', async () => {
			const hook = createScript(
				'pre-commit',
				'printf %s "$TERM_CODE_ASKPASS_TOKEN" > "$0.token"\nlong=$(printf "%10001s" x)\n"$GIT_ASKPASS" "$long" || "$GIT_ASKPASS" Dobre',
			);
			try {
				work.repository.git('config', 'core.hooksPath', hook.folder);
				work.repository.write('a.txt', 'zmiana\n');
				answers = ['tak'];
				await work.run('commit', { message: 'x', all: true });
				assert.deepEqual(questions(), ['Dobre']);
				events = [];
				const token = fs.readFileSync(`${hook.file}.token`, 'utf8');
				assert.match(token, /^[0-9a-f]{64}$/);
				assert.equal(await send(request(token)), '');
				assert.deepEqual(events, []);
			} finally {
				hook.remove();
			}
		});
	});
});
