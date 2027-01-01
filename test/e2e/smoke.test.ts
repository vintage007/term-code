/**
 * A short check of everything that the program takes from outside its own code: language data, `ripgrep`, `node-pty`, the shell and Git.
 * `make test-package` runs it on the finished package in clean systems, and `make test-image` in the image.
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

describe('key features', { concurrency: 4 }, () => {
	it('starts through a link from a folder with a space and prints the versions', () => {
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

	it('contains no tests or testers', { skip: !process.env['TERM_CODE_PROGRAM'] }, () => {
		const folder = path.join(fs.realpathSync(PROGRAM[0]!), '../..'),
			names = fs.readdirSync(folder, { recursive: true, encoding: 'utf8' });
		assert.ok(names.includes('lib/cli.mjs'));
		assert.deepEqual(
			names.filter(name => /(^|\/)(test|soak)/.test(name)),
			[],
		);
	});

	it('highlights, saves and leaves everything in order', () =>
		withApp(
			files,
			async (app, { root, file }) => {
				await app.until('const jeden');
				const { x, y } = app.find('const jeden');
				await app.until(() => app.color(x, y).fg !== app.color(x + 6, y).fg, 'different colors of a keyword and a name');
				await app.press('// ', /●/);
				await app.press(KEY.ctrl('s'), 'a.ts ×');
				assert.equal(fs.readFileSync(file('a.ts'), 'utf8'), '// const jeden = 1;\n');
				app.send(KEY.ctrl('q'));
				await app.exited();
				assert.equal(app.exitCode, 0);
				assert.ok(app.isRestored);
				assert.deepEqual(fs.readdirSync(path.join(root, 'r')), [], 'the private folder disappears together with the server');
			},
			{ target: 'a.ts' },
		));

	it('finds a file by name and text in the project', () =>
		withApp(files, async app => {
			await app.until('a.ts');
			await app.press(KEY.ctrl('p') + 'b.txt', /b\.txt\s+src/);
			await app.press(KEY.enter, /1 {2}igła/);
			await app.press(KEY.findInFiles + 'jeden', '1 result in 1 file');
		}));

	it('runs commands in the terminal', () =>
		withApp(files, async app => {
			await app.until('a.ts');
			// Bash acting as `sh` removes an inherited `PS1`, so behind the package's launcher the prompt may be different.
			await app.press(KEY.ctrlJ, /│.*\$ +$/);
			await app.press('echo po""włoka' + KEY.enter, 'powłoka');
		}));

	it('without Git in the system says what is missing', { skip: hasGit }, () =>
		withApp(
			{ ...files, '.git/HEAD': 'ref: refs/heads/main\n' },
			async app => {
				await app.until('a.ts');
				await app.press(KEY.ctrl('k') + 'g', 'Install Git');
			},
			{ prepare: trust },
		),
	);

	it('asks for a Git password', { skip: !hasGit }, () =>
		withRepository(async (app, repository, fixture) => {
			const remote = await serveRepository(addRemote(repository, fixture), { user: 'ja', password: 'tajne' });
			try {
				repository.git('remote', 'set-url', 'origin', remote.url);
				await app.until(() => app.status.includes('↻'), 'branch connected');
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
