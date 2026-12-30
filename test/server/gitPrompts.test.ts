import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import { after, afterEach, before, beforeEach, describe, it } from 'node:test';
import type { GitPromptEvent } from '../../src/shared/protocol.js';
import { createScript } from '../gitRepository.js';
import { serveRepository, type HttpRepository } from '../httpRepository.js';
import { GitServer, type Workspace } from './gitHarness.js';

describe('pytania Gita i SSH', () => {
	let server: GitServer, work: Workspace;
	/** Zdarzenia, które dostał klient, i to, co na nie odpowiada. */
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

	/** Program, który Git znajdzie pod nazwą `ssh`, gdy ustawienia nie wskazują innego. */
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

		it('przekazuje login i hasło bez zmian', async () => {
			answers = ['ja', 'tajne $(hasło) "ą"'];
			await fetch();
			const { host } = new URL(remote.url);
			assert.deepEqual(questions(), [`Username for 'http://${host}': `, `Password for 'http://ja@${host}': `]);
			assert.equal(events.filter(({ type }) => type === 'end').length, 2);
		});

		it('po złym haśle mówi, że się nie udało', async () => {
			answers = ['ja', 'złe'];
			await assert.rejects(fetch(), /Authentication failed/);
		});

		it('odmowa przerywa polecenie, a nie jest błędem', async () => {
			answers = [undefined];
			await assert.rejects(fetch(), isRefusal);
			assert.equal(questions().length, 1);
		});

		it('gdy nikt nie słucha, od razu odmawia', async () => {
			listener.dispose();
			await assert.rejects(fetch(), isRefusal);
		});

		it('rozłączenie klienta w trakcie pytania to też odmowa', async () => {
			listener.dispose();
			listen(false);
			const refused = assert.rejects(fetch(), isRefusal);
			while (!questions().length) {
				await new Promise(resolve => setTimeout(resolve, 5));
			}
			listener.dispose();
			await refused;
		});

		it('czekanie na odpowiedź nie wstrzymuje pozostałych zmian', async () => {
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
		/** Udaje SSH: zadaje pytania, zapisuje odpowiedzi i łączy się z repozytorium na tym samym dysku. */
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

		it('przekazuje pytanie w kilku wierszach i odpowiedzi', async () => {
			const read = useSsh(
				`test "$SSH_ASKPASS_REQUIRE" = force || exit 1\nask "The authenticity of host 'x' can't be established.\nAre you sure (yes/no)? "\nask "Enter passphrase for key '/a b/id': "`,
			);
			answers = ['yes', ''];
			await fetch();
			assert.deepEqual(questions(), [
				"The authenticity of host 'x' can't be established.\nAre you sure (yes/no)? ",
				"Enter passphrase for key '/a b/id': ",
			]);
			assert.equal(read(), 'yes\n\n', 'pusta odpowiedź to nie odmowa');
		});

		it('także stara wersja SSH pyta w systemie bez okien, a zaczepy nie widzą zmienionej zmiennej', async () => {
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

		it('po odmowie nie pyta drugi raz', async () => {
			useSsh('ask pierwsze & wait $!; "$SSH_ASKPASS" drugie; exit 255');
			await assert.rejects(fetch(), isRefusal);
			assert.deepEqual(questions(), ['pierwsze']);
		});

		it('zamyka pytanie, gdy odpowiedź przestała być potrzebna', async () => {
			listener.dispose();
			listen(false);
			// SSH przerywa program pytający po dotknięciu klucza sprzętowego.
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

	it('sprawdzanie stanu nigdy nie pyta', async () => {
		const trap = createScript('pulapka', 'env | grep -c ASKPASS > "$0.wynik"');
		try {
			work.repository.git('config', 'core.fsmonitor', trap.file);
			await work.run('status', {});
			assert.equal(fs.readFileSync(`${trap.file}.wynik`, 'utf8').trim(), '0');
		} finally {
			trap.remove();
		}
	});

	describe('gniazdo', () => {
		const socketPath = (): string => path.join(path.dirname(server.server.socketPath), 'a');
		/** Wysyła dane i zwraca odpowiedź; pusta oznacza zamknięte połączenie. */
		const send = async (data: string, end = false): Promise<string> => {
			const socket = net.createConnection({ path: socketPath() });
			let received = '';
			// Serwer może zamknąć połączenie, zanim przeczyta wszystko.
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

		it('jest dostępne tylko dla użytkownika', () => {
			assert.equal(fs.statSync(socketPath()).mode & 0o777, 0o600);
			assert.equal(fs.statSync(path.dirname(socketPath())).mode & 0o777, 0o700);
		});

		const cases: [string, string, boolean?][] = [
			['bez tokenu', '{"prompt":"Hasło?"}\n'],
			['z pustym tokenem', request('')],
			['z błędnym tokenem', request('0'.repeat(64))],
			['z nazwą z prototypu obiektu', request('constructor')],
			['puste', '\n'],
			['ucięte', '{"token":"x"', true],
			['które nie jest obiektem', 'null\n'],
			['większe od limitu', 'x'.repeat(200_000)],
		];
		for (const [name, data, end] of cases) {
			it(`odrzuca pytanie ${name}`, async () => {
				assert.equal(await send(data, end), '');
				assert.deepEqual(events, []);
			});
		}

		it('token działa tylko w czasie polecenia, a za długiego pytania nie pokazuje', async () => {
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
