/** What the program writes to its log while the user works. */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { LOG_RETENTION_MS } from '../../src/shared/limits.js';
import { current, hasNot, OPEN_GIT, run, shows, withRepository } from './gitHarness.js';
import { KEY, PROGRAM, withApp, type App, type Fixture } from './harness.js';

const readLogs = (folder: string, name: 'client' | 'server'): string =>
	fs
		.readdirSync(folder)
		.filter(file => file.includes(name))
		.sort()
		.map(file => fs.readFileSync(path.join(folder, file), 'utf8'))
		.join('');
const logs = ({ data }: Fixture): string => path.join(data, 'logs');
const withLog = (level: string): readonly string[] => [...PROGRAM, '--log', level];
const quit = async (app: App): Promise<void> => {
	app.send(KEY.ctrl('q'));
	await app.exited();
};

describe('log', () => {
	it('contains the actions with files and results, but not what was typed', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, fixture) => {
				await app.until('a.txt');
				await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
				await app.press('sekret', /●/);
				await app.press(KEY.ctrl('s'), 'a.txt ×');
				await app.press(KEY.ctrl('k') + 'n', /│/);
				await quit(app);
				const client = readLogs(logs(fixture), 'client'),
					server = readLogs(logs(fixture), 'server'),
					file = JSON.stringify(fixture.file('a.txt'));
				for (const expected of [
					/^\S+ \[info\] client started \{"version":/,
					`[info] folder opened {"folder":${JSON.stringify(fixture.work)}}`,
					'[info] command {"id":"workbench.action.quickOpen"',
					`[info] file opened {"file":${file},"characters":4}`,
					`[info] command {"id":"workbench.action.files.save","file":${file}}`,
					/\[info\] command done \{"id":"workbench\.action\.files\.save","ms":\d+\}/,
					/\[info\] client stopped \{"code":0\}\n$/,
				]) {
					assert.ok(typeof expected === 'string' ? client.includes(expected) : expected.test(client), `${expected}\n${client}`);
				}
				assert.match(server, /^\S+ \[info\] server started \{/);
				assert.ok(server.includes(`[info] files.writeFile {"path":${file},"bytes":10,"ms":`), server);
				assert.match(server, /\[info\] server stopped \{"code":0\}\n$/);
				assert.doesNotMatch(client + server, /sekret|"input"/);
				assert.doesNotMatch(client + server, /\[(warn|error)\]/, 'an ordinary use leaves no errors');
			},
			{ command: withLog('info') },
		));

	it('says what Git did, without the commit message', () =>
		withRepository(
			async (app, repository, fixture) => {
				await app.press(OPEN_GIT, shows(app, ['⌄ Changes 1', 'a.txt M']), 'list of changes');
				await app.press(KEY.shiftTab + KEY.shiftTab + 'sekretny opis', 'sekretny opis');
				await app.press(run('git commit all'), 'Committed: sekretny opis');
				await app.press(run('git checkout to') + 'nowa', 'Create new branch...');
				// Git itself is ready earlier, and then the server might not write the entry before the exit.
				await app.press(KEY.enter, () => app.status.includes('⎇ nowa'), 'new branch');
				assert.equal(current(repository), 'nowa');
				await quit(app);
				const server = readLogs(logs(fixture), 'server');
				assert.match(server, /\[info\] git\.commit \{"folder":"[^"]+","all":true,"amend":false,"ms":\d+\}/);
				assert.match(server, /\[info\] git\.checkout \{[^\n]*"newBranch":"nowa"/);
				assert.doesNotMatch(server + readLogs(logs(fixture), 'client'), /sekretny/);
			},
			{ command: withLog('info'), change: repository => repository.write('a.txt', 'zmiana\n') },
		));

	it('with `--log trace` also contains the keys, and the program says so', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, fixture) => {
				await app.until('Everything you type is being saved');
				await app.press(KEY.escape, hasNot(app, 'Everything you type'));
				await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
				await app.press('sekret', /●/);
				await app.press(KEY.ctrl('s'), 'a.txt ×');
				await quit(app);
				const client = readLogs(path.join(fixture.root, 'dziennik'), 'client');
				assert.match(client, /\[trace\] input \{"type":"text","text":"sekret"\}/);
				assert.match(client, /\[trace\] input \{"type":"key","key":"s","ctrl":true/);
				assert.match(readLogs(path.join(fixture.root, 'dziennik'), 'server'), /\[trace\] files\.stat \{/);
				assert.ok(!fs.existsSync(logs(fixture)), 'the folder from TERM_CODE_LOG_DIR replaces the default one');
			},
			{ command: withLog('trace'), envFor: ({ root }) => ({ TERM_CODE_LOG_DIR: path.join(root, 'dziennik') }) },
		));

	it('leaves no file until it is turned on', () =>
		withApp({ 'a.txt': 'raz\n' }, async (app, fixture) => {
			await app.until('a.txt');
			await quit(app);
			assert.ok(!fs.existsSync(logs(fixture)));
		}));

	it('turned on once does not stay longer than a week', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, fixture) => {
				await app.until('a.txt');
				await quit(app);
				assert.deepEqual(fs.readdirSync(logs(fixture)), ['2026-12-31_20-30-05-server.log']);
			},
			{
				prepare: fixture => {
					fs.mkdirSync(logs(fixture), { recursive: true });
					for (const [name, age] of [
						['2026-12-31_20-30-05-client.log', LOG_RETENTION_MS + 60_000],
						['2026-12-31_20-30-05-server.log', LOG_RETENTION_MS - 60_000],
					] as const) {
						const file = path.join(logs(fixture), name),
							time = new Date(Date.now() - age);
						fs.writeFileSync(file, '');
						fs.utimesSync(file, time, time);
					}
				},
			},
		));

	it('does not stop the program when the folder cannot be used', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, { file }) => {
				await app.until('The log is not being saved');
				await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
				await app.press('X', /●/);
				await app.press(KEY.ctrl('s'), 'a.txt ×');
				assert.equal(fs.readFileSync(file('a.txt'), 'utf8'), 'Xraz\n');
				await quit(app);
				assert.equal(app.exitCode, 0);
			},
			{ command: withLog('info'), envFor: ({ file }) => ({ TERM_CODE_LOG_DIR: file('a.txt') }) },
		));

	it('has no error after quitting while a file is still being read', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, fixture) => {
				await app.until('a.txt');
				const server = app.serverPid,
					client = (): string => readLogs(logs(fixture), 'client');
				// A stopped server does not answer, so the file is certainly still being read.
				process.kill(server, 'SIGSTOP');
				try {
					app.send(KEY.enter + KEY.ctrl('q'));
					await app.until(() => client().includes('client stopping'), 'start of quitting');
				} finally {
					process.kill(server, 'SIGCONT');
				}
				await app.exited();
				assert.equal(app.exitCode, 0);
				assert.match(client(), /\[info\] interrupted by quitting \{"message":"Unable to open 'a\.txt'/);
				assert.doesNotMatch(client(), /\[(warn|error)\]/);
			},
			{ command: withLog('info') },
		));

	it('contains the reason when the server disappears, and the program keeps running', () =>
		withApp(
			{ 'a.txt': 'raz\n' },
			async (app, fixture) => {
				await app.until('a.txt');
				process.kill(app.serverPid, 'SIGKILL');
				await app.until('server has stopped');
				// VS Code tries to connect again. The level depends on whether the folder with the socket is already gone. On Linux the killed
				// server may still accept the connection and drop it a moment later, and then the error comes from reading or writing.
				await app.until(
					() => /\[(trace|error)\] Error: (connect|read|write) E/.test(readLogs(logs(fixture), 'client')),
					'attempt to connect',
				);
				assert.match(readLogs(logs(fixture), 'client'), /\[error\] server exited \{"code":null,"signal":"SIGKILL"/);
				await quit(app);
				assert.equal(app.exitCode, 0);
			},
			{ command: withLog('trace') },
		));
});
