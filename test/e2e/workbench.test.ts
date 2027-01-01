import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { stopsDrawing } from './gitHarness.js';
import { App, createFixture, KEY, withApp } from './harness.js';

const read = (file: string): string => fs.readFileSync(file, 'utf8');
const touchLater = (file: string, content: string): void => {
	fs.writeFileSync(file, content);
	fs.utimesSync(file, new Date(), new Date(Date.now() + 5000));
};

describe('window', { concurrency: 4 }, () => {
	it('exits without an error also while the folder is still being loaded', () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			// The window appears before the first answer of the server.
			await app.until(() => app.output !== '', 'start');
			app.send(KEY.ctrl('q'));
			await app.exited();
			assert.doesNotMatch(app.output, /Canceled/);
			assert.equal(app.exitCode, 0);
		}));

	it('asks about unsaved changes on exit', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('q'), 'Do you want to save the changes you made to a.txt?');
				await app.press(KEY.escape, () => !app.screen.join('').includes('Do you want to save'), 'Escape cancels');
				await app.press(KEY.ctrl('q'), '[Save]');
				await app.press(KEY.right, "[Don't Save]");
				app.send(KEY.enter);
				await app.exited();
				assert.equal(app.exitCode, 0);
				assert.equal(read(file('a.txt')), 'raz');
			},
			{ target: 'a.txt' },
		));

	it('closes a file whose saving is in progress without asking', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('s') + KEY.ctrl('w'), 'Show All Commands');
				assert.equal(read(file('a.txt')), 'Xraz');
				assert.doesNotMatch(app.output, /Do you want to save/);
			},
			{ target: 'a.txt' },
		));

	it('closing a file that is being loaded from disk again shows no error', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.f1 + 'File: Revert File' + KEY.enter + KEY.ctrl('w'), 'Show All Commands');
				await stopsDrawing(app);
				assert.doesNotMatch(app.output, /disposed/);
			},
			{ target: 'a.txt' },
		));

	it('closing files that another program has just changed shows no error', () => {
		const names = Array.from({ length: 8 }, (_, i) => `plik-${i}.txt`);
		return withApp(Object.fromEntries(names.map(name => [name, `przed ${name}`])), async (app, { file }) => {
			await app.until(names.at(-1)!);
			for (const name of names) {
				await app.press(KEY.ctrl('p') + name + KEY.enter, `przed ${name}`);
			}
			names.forEach(name => touchLater(file(name), `po ${name}`));
			// The news about the changes comes after a moment that differs between systems, so one of the files is closed right after it.
			for (let closed = 0; closed < names.length; closed++) {
				await new Promise(resolve => setTimeout(resolve, 20));
				app.send(KEY.ctrl('w'));
			}
			await app.until('Show All Commands');
			await stopsDrawing(app);
			assert.doesNotMatch(app.output, /disposed/);
		});
	});

	it('asks when something was typed after the saving started', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('s') + 'Y' + KEY.ctrl('w'), 'Do you want to save the changes you made to a.txt?');
				await app.press(KEY.enter, 'Show All Commands');
				assert.equal(read(file('a.txt')), 'XYraz');
			},
			{ target: 'a.txt' },
		));

	it('saves on exit and leaves the terminal and the system in order', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file, root }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X' + KEY.ctrl('q'), '[Save]');
				app.send(KEY.enter);
				await app.exited();
				assert.equal(read(file('a.txt')), 'Xraz');
				assert.ok(app.isRestored);
				assert.deepEqual(fs.readdirSync(path.join(root, 'r')), [], 'the private folder disappears');
				assert.doesNotMatch(execFileSync('ps', ['-axo', 'args'], { encoding: 'utf8' }), new RegExp(root), 'the server exited');
			},
			{ target: 'a.txt' },
		));

	it("does not overwrite someone else's changes without asking", () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				await app.press('X', /●/);
				touchLater(file('a.txt'), 'cudze');
				await app.press(KEY.ctrl('s'), 'The content of the file is newer');
				assert.equal(read(file('a.txt')), 'cudze');
				await app.press(KEY.right + KEY.enter, /1 {2}cudze/, 'Revert loads the version from disk');
				await app.press('Y', /●/);
				touchLater(file('a.txt'), 'znowu cudze');
				await app.press(KEY.ctrl('s'), '[Overwrite]');
				await app.press(KEY.enter, /×/);
				assert.match(read(file('a.txt')), /Y/);
			},
			{ target: 'a.txt' },
		));

	it('notices changes on disk', () =>
		withApp({ 'a.txt': 'raz' }, async (app, { file }) => {
			await app.press(KEY.enter, 'Ln 1, Col 1', 'a key from before the folder loaded is not lost');
			// Watching files on macOS starts with a delay.
			await new Promise(resolve => setTimeout(resolve, 300));
			fs.writeFileSync(file('nowy.txt'), '');
			await app.until('nowy.txt', 'new file in the Explorer');
			touchLater(file('a.txt'), 'zmienione');
			await app.until('zmienione', 'new content in the editor');
			fs.rmSync(file('nowy.txt'));
			await app.until(() => !app.screen.join('').includes('nowy.txt'), 'a deleted file disappears');
		}));

	it('notices a change made right after the file was opened', () => {
		// Every file is in a folder of its own, because in a folder that is already expanded the program would notice the change anyway.
		const names = Array.from({ length: 5 }, (_, i) => `kat-${i}/plik-${i}.txt`);
		return withApp(Object.fromEntries(names.map(name => [name, `przed ${name}`])), async (app, { file }) => {
			await app.until('› kat-4');
			for (const name of names) {
				await app.press(KEY.ctrl('p') + name + KEY.enter, `przed ${name}`);
				touchLater(file(name), `po ${name}`);
				await app.until(`po ${name}`);
			}
		});
	});

	it('a folder deleted together with what was expanded in it disappears without an error', () =>
		withApp({ 'src/lib/a.txt': 'raz', 'src/b.txt': 'dwa', 'c.txt': 'trzy' }, async (app, { file }) => {
			const isShown = (name: string): boolean => app.screen.some(line => new RegExp(`^.{6} *${name} *│`).test(line));
			await app.press(KEY.ctrl('p') + 'src/lib/a.txt' + KEY.enter, /1 {2}raz/);
			await app.until(() => isShown('⌄ lib'), 'expanded folder');
			await app.press(KEY.ctrl('w'), 'Show All Commands');
			// Watching files on macOS starts with a delay.
			await new Promise(resolve => setTimeout(resolve, 300));
			fs.rmSync(file('src'), { recursive: true });
			await app.until(() => !isShown('src') && isShown('c.txt'), 'the folder disappears');
			await stopsDrawing(app);
			assert.doesNotMatch(app.output, /nonexistent/);
			fs.mkdirSync(file('src/lib'), { recursive: true });
			fs.writeFileSync(file('src/lib/nowy.txt'), 'nowy');
			await app.until(() => isShown('› src'), 'the folder is back');
			await app.press(KEY.ctrl('p') + 'src/lib/nowy.txt' + KEY.enter, /1 {2}nowy/);
			await app.until(() => isShown('⌄ lib'), 'expanded again');
		}));

	it('switches and closes tabs', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.until('b.txt');
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press(KEY.f6 + KEY.down + KEY.enter, /1 {2}BBB/);
			await app.press('\x1d', /1 {2}AAA/, 'Ctrl+] next tab');
			await app.press('\x1b2', /1 {2}BBB/, 'Alt+2 second tab');
			await app.press(KEY.ctrl('w'), /1 {2}AAA/, 'after closing the previous one returns');
			await app.press(KEY.ctrl('b'), () => !app.tabs.includes('EXPLORER'), 'Ctrl+B hides the side bar');
		}));

	it('Ctrl+] and Ctrl+[ go around the tabs in a loop and do not change the file', () =>
		withApp({ 'a.txt': '\tAAA', 'b.txt': '\tBBB', 'c.txt': '\tCCC' }, async app => {
			await app.until('c.txt');
			await app.press(' ' + KEY.down + ' ' + KEY.down + KEY.enter, 'CCC');
			await app.press(KEY.nextTab, 'AAA', 'from the last to the first');
			await app.press(KEY.previousTab, 'CCC', 'from the first to the last');
			await app.press(KEY.previousTab, 'BBB');
			await app.press('\x1b[27;5;91~', 'AAA', 'the same shortcut in tmux and xterm');
			await app.press('\x1b[5;5~', 'CCC', 'Ctrl+PageUp does the same');
			assert.doesNotMatch(app.tabs, /●/);
		}));

	it('Ctrl+K S saves everything and does not type a letter', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async (app, { file }) => {
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press('X' + KEY.ctrl('p') + 'b.txt' + KEY.enter, /1 {2}BBB/);
			await app.press('Y', /a\.txt ● .b\.txt ●/);
			await app.press(KEY.ctrl('k') + 's', /a\.txt × .b\.txt ×/);
			assert.equal(read(file('a.txt')), 'XAAA');
			assert.equal(read(file('b.txt')), 'YBBB');
		}));

	it('after an unknown second key says so, and typing keeps working', () =>
		withApp(
			{ 'a.txt': 'AAA' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.ctrl('k') + 'q', 'The key combination (Ctrl+K, Q) is not a command.');
				await app.press(KEY.ctrl('k') + 'ś', '(Ctrl+K, ś) is not a command', 'also a character outside the US layout');
				await app.press(KEY.ctrl('k') + 'qXY', /1 {2}XYAAA/, 'only the second key of the shortcut is lost');
			},
			{ target: 'a.txt' },
		));

	it('the space bar in the Explorer shows files without leaving the list', () =>
		withApp({ 'k/x.txt': '', 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.until('b.txt');
			await app.press(' ', 'x.txt', 'expands a folder');
			await app.press(' ', () => !app.screen.join('').includes('x.txt'), 'collapses a folder');
			// Without waiting: the second space concerns the next file, although the first one is still loading.
			await app.press(KEY.down + ' ' + KEY.down + ' ', /1 {2}BBB/);
			assert.match(app.tabs, /a\.txt × .b\.txt ×/);
			await app.press(KEY.up + KEY.enter + 'X', /1 {2}XAAA/, 'only Enter moves to the file');
		}));

	it('Ctrl+Shift+E goes to the Explorer and back, and Ctrl+0 and Ctrl+1 in the chosen direction', () =>
		withApp({ 'a.txt': 'AAA', 'b.txt': 'BBB' }, async app => {
			await app.press(KEY.enter, /1 {2}AAA/);
			await app.press(KEY.showExplorer + KEY.down + KEY.enter, /1 {2}BBB/);
			await app.press(KEY.showExplorer + KEY.showExplorer + 'X', /1 {2}XBBB/, 'the second press goes back');
			await app.press(KEY.ctrlDigit(0) + KEY.ctrlDigit(0) + KEY.up + KEY.enter, /1 {2}AAA/, 'Ctrl+0 does not toggle');
			await app.press(KEY.ctrlDigit(0) + KEY.ctrlDigit(1) + 'Y', /1 {2}YAAA/);
			await app.press(KEY.ctrl('b'), () => !app.tabs.includes('EXPLORER'));
			await app.press(KEY.ctrlDigit(0), 'EXPLORER', 'Ctrl+0 shows the hidden bar');
		}));

	it('shows control characters instead of executing them', () =>
		withApp({ 'zly\x1b[2J.txt': 'przed\x1b[2J\x1b]52;c;eA==\x07po' }, async app => {
			await app.until('zly␛[2J.txt');
			await app.press(KEY.enter, 'przed␛[2J␛]52;c;eA==␇po');
			assert.match(app.tabs, /EXPLORER/);
		}));

	it('composite emoji do not break the layout', () =>
		withApp({ 'a.txt': 'a👩‍💻b 🇵🇱 世界\ndrugi\n' }, async app => {
			await app.press(KEY.enter, 'drugi');
			for (const line of app.screen.slice(1, 20)) {
				assert.equal(line[33], '│', line);
			}
		}));

	it('adjusts to the window size', () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			await app.press(KEY.enter, 'Ln 1, Col 1');
			app.resize(80, 24);
			await app.until(() => app.status.includes('Ln 1, Col 1') && app.screen.length === 24);
			app.resize(20, 5);
			await app.until('Terminal too small');
			app.resize(140, 45);
			await app.until(() => app.screen[44]!.includes('Ln 1, Col 1'));
		}));

	it('draws everything again after a size that lasted only a moment', () =>
		withApp({ 'a.txt': 'raz' }, async app => {
			await app.press(KEY.enter, 'Ln 1, Col 1');
			await stopsDrawing(app);
			const before = app.screen;
			// The program learns about both changes at once, when the size is the same as before. The terminal has already cut the lines.
			for (let i = 0; i < 20; i++) {
				app.resize(40, 12);
				app.resize(100, 30);
				assert.notDeepEqual(app.screen, before);
				await app.until(() => JSON.stringify(app.screen) === JSON.stringify(before), 'the same screen as before');
			}
		}));

	it('says why it did not save the file', { skip: process.getuid?.() === 0 }, () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				fs.chmodSync(file('a.txt'), 0o444);
				await app.press('X' + KEY.ctrl('s'), "Failed to save 'a.txt'");
				await app.press(KEY.escape, () => !app.screen.join('').includes('Failed to save'));
				assert.match(app.tabs, /●/, 'the changes stay in the editor');
				await app.press(KEY.ctrl('s') + KEY.ctrl('w'), "Failed to save 'a.txt'", 'closing does not hide the reason');
				await app.press(KEY.escape, () => !app.screen.join('').includes('Failed to save'));
				assert.match(app.tabs, /●/, 'the file stays open');
				assert.doesNotMatch(app.output, /Do you want to save/);
			},
			{ target: 'a.txt' },
		),
	);

	it('keeps working after the server is killed before it reads what it was sent', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async (app, { file }) => {
				await app.until('Ln 1, Col 1');
				const server = app.serverPid;
				// A stopped process reads nothing, so the system reports the loss of data and not an ordinary end of the connection.
				process.kill(server, 'SIGSTOP');
				await app.press('ważne ' + KEY.ctrl('s'), /1 {2}ważne raz/);
				await stopsDrawing(app);
				process.kill(server, 'SIGKILL');
				await app.until('The term-code server has stopped');
				assert.match(app.screen.join('\n'), /1 {2}ważne raz/, 'the changes can still be copied');
				assert.equal(read(file('a.txt')), 'raz');
				await app.press('X', /1 {2}ważne Xraz/, 'typing still works');
				await app.press(
					KEY.ctrl('q'),
					'Do you want to save the changes you made to a.txt?',
					'saving that never ends does not block the exit',
				);
				await app.press(KEY.right, "[Don't Save]");
				app.send(KEY.enter);
				await app.exited();
				assert.equal(app.exitCode, 0);
			},
			{ target: 'a.txt' },
		));

	for (const [name, signal, code, isServerSignalled] of [
		['after the connection drops', 'SIGHUP', 129, true],
		['when the system shuts down', 'SIGTERM', 143, true],
		['after being ended from outside', 'SIGTERM', 143, false],
	] as const) {
		it(`keeps unsaved changes ${name}`, async () => {
			const fixture = createFixture({ 'a.txt': 'raz' });
			const first = new App(fixture, 'a.txt');
			try {
				await first.until('Ln 1, Col 1');
				await first.press('ważne ', /●/);
				if (isServerSignalled) {
					process.kill(first.serverPid, signal);
				}
				first.kill(signal);
				await first.exited();
				assert.equal(first.exitCode, code);
				assert.ok(first.isRestored);
				assert.equal(read(fixture.file('a.txt')), 'raz');
				const second = new App(fixture, 'a.txt');
				await second.until('Unsaved content of');
				const shown = path.join(fixture.data, 'recovery/shown');
				const [entry] = fs.readdirSync(shown);
				assert.equal(read(path.join(shown, entry!, 'content')), 'ważne raz');
				second.send(KEY.ctrl('q'));
				await second.exited();
			} finally {
				fixture.remove();
			}
		});
	}

	it('works without colors, and the selection is still visible', () =>
		withApp(
			{ 'a.txt': 'raz' },
			async app => {
				await app.until('Ln 1, Col 1');
				await app.press(KEY.shiftRight, '(1 selected)');
			},
			{ target: 'a.txt', env: { NO_COLOR: '1' } },
		));
});
