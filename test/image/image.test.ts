/**
 * Obraz widziany z zewnątrz, tak jak używa go użytkownik: `docker run -it` z podmontowanym katalogiem, bez sieci i z systemem
 * plików tylko do odczytu. Uruchamia go `make test-image`, bo wymaga Dockera i zbudowanego obrazu.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { App, createFixture, KEY, type Fixture } from '../e2e/harness.js';

const IMAGE = process.env['TERM_CODE_IMAGE']!;
const { uid, gid } = os.userInfo();
const USER = ['--user', `${uid}:${gid}`];
const docker = (...args: string[]): string => execFileSync('docker', args, { encoding: 'utf8', stdio: 'pipe' });
/** The `docker` command may be Podman. By default it adds a writable `/tmp`, so the test would miss a write outside `/data`. */
const READ_ONLY = ['--read-only', ...(docker('version').includes('Podman') ? ['--read-only-tmpfs=false'] : [])];

function start(fixture: Fixture, name: string): App {
	const command = ['docker', 'run', '--interactive', '--tty', '--name', name, ...READ_ONLY, '--network', 'none'];
	command.push(...USER, '--env', 'TERM', '--env', 'COLORTERM');
	command.push('--volume', `${fixture.work}:/work`, '--volume', `${name}:/data`, IMAGE);
	// Podman keeps container state in this folder, so `docker stop` and the test's other commands must use the same one.
	const env = { HOME: os.homedir(), XDG_RUNTIME_DIR: process.env['XDG_RUNTIME_DIR'] ?? '' };
	return new App(fixture, 'a.txt', { command, env });
}

/** Uruchamia obraz z katalogiem projektu z `fixture`. Dane programu zostają w nazwanym wolumenie. */
async function withContainer(run: (app: App, fixture: Fixture, name: string) => Promise<void>): Promise<void> {
	const fixture = createFixture({ 'a.txt': 'raz\n' }),
		name = path.basename(fixture.root);
	try {
		await run(start(fixture, name), fixture, name);
	} finally {
		docker('rm', '--force', '--volumes', name);
		docker('volume', 'rm', '--force', name);
		fixture.remove();
	}
}

describe('obraz', { concurrency: 4 }, () => {
	it('zapisuje w podmontowanym katalogu jako użytkownik i kończy się bez śladu', () =>
		withContainer(async (app, { file }, name) => {
			await app.until('Ln 1, Col 1');
			await app.press('X', /●/);
			await app.press(KEY.ctrl('s'), 'a.txt ×');
			assert.equal(fs.readFileSync(file('a.txt'), 'utf8'), 'Xraz\n');
			assert.equal(fs.statSync(file('a.txt')).uid, uid);
			app.send(KEY.ctrl('q'));
			await app.exited();
			assert.equal(app.exitCode, 0);
			assert.ok(app.isRestored);
			// Podman itself writes the container name to /etc.
			assert.match(docker('diff', name), /^(C \/etc\n)?$/, 'nic poza /data i /work');
		}));

	it('dopasowuje się do nowego rozmiaru okna', () =>
		withContainer(async app => {
			await app.until('Ln 1, Col 1');
			app.resize(140, 40);
			await app.until(() => app.status.trimEnd().length > 100 && app.status.includes('Ln 1, Col 1'), 'pasek stanu na całą szerokość');
		}));

	it('po `docker stop` oddaje terminal, a następny kontener podaje, gdzie są niezapisane zmiany', () =>
		withContainer(async (app, fixture, name) => {
			await app.until('Ln 1, Col 1');
			await app.press('niezapisane ', /●/);
			docker('stop', name);
			await app.exited();
			assert.equal(app.exitCode, 143);
			assert.ok(app.isRestored);

			docker('rm', name);
			const next = start(fixture, name);
			await next.until('recovery/shown');
			const readCopy = (...user: string[]): string =>
				docker(
					'run',
					'--rm',
					...user,
					'--volume',
					`${name}:/data`,
					'--entrypoint',
					'sh',
					IMAGE,
					'-c',
					'cat /data/.term-code/recovery/shown/*/content',
				);
			assert.equal(readCopy(...USER), 'niezapisane raz\n');
			assert.throws(() => readCopy('--user', '12345:12345'), /Permission denied/, 'kopia jest prywatna');
		}));

	it('nie zostawia martwych procesów po poleceniach z terminala', () =>
		withContainer(async (app, _fixture, name) => {
			await app.until('Ln 1, Col 1');
			await app.press(KEY.ctrlJ, /\$ +$/);
			// Proces z podpowłoki traci rodzica, więc po jego końcu musi go sprzątnąć pierwszy proces kontenera.
			await app.press('(sleep 0.2 &); echo go""towe' + KEY.enter, 'gotowe');
			await app.until(() => !/sleep/.test(docker('top', name)), 'koniec procesu w tle');
			assert.doesNotMatch(docker('top', name), /defunct/);
		}));
});
