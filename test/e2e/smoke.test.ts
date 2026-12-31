/**
 * Krótki przegląd wszystkiego, co program bierze spoza własnego kodu: danych języków, `ripgrep`, `node-pty`, powłoki i Gita.
 * `make test-package` uruchamia go na gotowej paczce w czystych systemach, a `make test-image` w obrazie.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { serveRepository } from '../httpRepository.js';
import { addRemote, run, text, trust, withRepository } from './gitHarness.js';
import { KEY, PROGRAM, withApp } from './harness.js';

const files = { 'a.ts': 'const jeden = 1;\n', 'src/b.txt': 'igła\n' };
const hasGit = spawnSync('git', ['--version']).status === 0;

describe('najważniejsze funkcje', { concurrency: 4 }, () => {
	it('uruchamia się przez dowiązanie z katalogu ze spacją i podaje wersje', () => {
		const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tc moje programy-')),
			[command, ...args] = PROGRAM as [string, ...string[]],
			link = path.join(folder, 'term-code');
		try {
			fs.symlinkSync(command, link);
			assert.match(
				execFileSync(link, [...args, '--version'], { encoding: 'utf8' }),
				/^\d+\.\d+\.\d+(-rc\d+)?\n\S+\nBased on Code - OSS \d+\.\d+\.\d+\n$/,
			);
		} finally {
			fs.rmSync(folder, { recursive: true });
		}
	});

	it('koloruje, zapisuje i zostawia po sobie porządek', () =>
		withApp(
			files,
			async (app, { root, file }) => {
				await app.until('const jeden');
				const { x, y } = app.find('const jeden');
				await app.until(() => app.color(x, y).fg !== app.color(x + 6, y).fg, 'różne kolory słowa kluczowego i nazwy');
				await app.press('// ', /●/);
				await app.press(KEY.ctrl('s'), 'a.ts ×');
				assert.equal(fs.readFileSync(file('a.ts'), 'utf8'), '// const jeden = 1;\n');
				app.send(KEY.ctrl('q'));
				await app.exited();
				assert.equal(app.exitCode, 0);
				assert.ok(app.isRestored);
				assert.deepEqual(fs.readdirSync(path.join(root, 'r')), [], 'prywatny katalog znika razem z serwerem');
			},
			{ target: 'a.ts' },
		));

	it('znajduje plik po nazwie i tekst w projekcie', () =>
		withApp(files, async app => {
			await app.until('a.ts');
			await app.press(KEY.ctrl('p') + 'b.txt', /b\.txt\s+src/);
			await app.press(KEY.enter, /1 {2}igła/);
			await app.press(KEY.findInFiles + 'jeden', '1 result in 1 file');
		}));

	it('uruchamia polecenia w terminalu', () =>
		withApp(files, async app => {
			await app.until('a.ts');
			// Bash w roli `sh` usuwa odziedziczone `PS1`, więc za plikiem startowym paczki znak zachęty może być inny.
			await app.press(KEY.ctrlJ, /│.*\$ +$/);
			await app.press('echo po""włoka' + KEY.enter, 'powłoka');
		}));

	it('bez Gita w systemie mówi, czego brakuje', { skip: hasGit }, () =>
		withApp(
			{ ...files, '.git/HEAD': 'ref: refs/heads/main\n' },
			async app => {
				await app.until('a.ts');
				await app.press(KEY.ctrl('k') + 'g', 'Install Git');
			},
			{ prepare: trust },
		),
	);

	it('pyta o hasło Gita', { skip: !hasGit }, () =>
		withRepository(async (app, repository, fixture) => {
			const remote = await serveRepository(addRemote(repository, fixture), { user: 'ja', password: 'tajne' });
			try {
				repository.git('remote', 'set-url', 'origin', remote.url);
				await app.until(() => app.status.includes('↻'), 'połączona gałąź');
				await app.press(run('git fetch'), 'Username for');
				await app.press('ja' + KEY.enter, 'Password for');
				await app.press('tajne' + KEY.enter, 'Fetched the latest commits');
				assert.doesNotMatch(text(app), /tajne/);
			} finally {
				remote.close();
			}
		}),
	);
});
