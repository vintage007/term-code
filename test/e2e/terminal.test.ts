import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isRunning } from '../isRunning.js';
import { KEY, withApp, type App } from './harness.js';

const files = { 'a.txt': 'raz\n', 'b.txt': 'dwa\n' };
const text = (app: App): string => app.screen.join('\n');
const has = (app: App, value: string | RegExp) => (): boolean =>
	typeof value === 'string' ? text(app).includes(value) : value.test(text(app));
const hasNot = (app: App, value: string | RegExp) => (): boolean => !has(app, value)();
/** An empty prompt. After Ctrl+C we must wait for it, because the shell discards characters typed at the same moment. */
const PROMPT = /│\$ +$/;
/** Opens the panel and waits for the prompt. */
const open = async (app: App): Promise<void> => {
	await app.until('a.txt');
	await app.press(KEY.ctrlJ, PROMPT);
};
const run = (command: string): string => command + KEY.enter;

describe('terminal', { concurrency: 4 }, () => {
	it('runs commands in the open folder and shows colors', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('ls'), /a\.txt\s+b\.txt/);
			await app.press(run("printf '\\033[31mczer''wony\\033[0m zwykły'"), 'czerwony zwykły');
			const y = app.screen.findIndex(line => line.includes('czerwony zwykły')),
				x = app.screen[y]!.indexOf('czerwony');
			assert.notEqual(app.color(x, y).fg, app.color(x + 9, y).fg);
			await app.press(run('sleep 100'), '1: sleep', 'the tab shows the running program');
			await app.press(KEY.ctrl('c'), PROMPT);
			await app.press(run('echo prze""rwane'), 'przerwane');
		}));

	it('toggles the panel and the focus', () =>
		withApp(files, async app => {
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press(KEY.f6 + KEY.f6 + 'X', /1 {2}Xraz/, 'panel, side bar, editor');
			await app.press(KEY.ctrlBacktick + 'echo te""raz' + KEY.enter, 'teraz', 'a visible terminal gets the focus');
			await app.press(KEY.ctrlBacktick, hasNot(app, 'TERMINAL'), 'hides when it has the focus');
			await app.press('Y', /1 {2}XYraz/);
			await app.press(KEY.ctrlJ, 'teraz', 'the shell was running in the background');
			await app.press(KEY.ctrlJ, hasNot(app, 'TERMINAL'));
		}));

	it('Ctrl+J returns to the terminal after a file is opened from the Explorer', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(KEY.showExplorer + KEY.down + KEY.enter, /1 {2}dwa/);
			await app.press(KEY.ctrlJ + 'echo z po""wrotem' + KEY.enter, 'z powrotem', 'the panel stays, and typing goes to the shell');
			assert.match(app.tabs, /b\.txt ×/, 'the file is unchanged');
			await app.press(KEY.ctrlJ, hasNot(app, 'TERMINAL'), 'the second press hides the panel');
			await app.press(KEY.ctrl('w'), 'Show All Commands', "Ctrl+W closes the file's tab");
		}));

	it('Ctrl+Shift+J opens another terminal, and in search the pattern fields', () =>
		withApp(files, async app => {
			await app.until('a.txt');
			await app.press(KEY.ctrlShiftJ, /▎ 1: /);
			await app.press(KEY.ctrlShiftJ, /▎ 2: /, 'also with the focus in the terminal');
			await app.press(KEY.findInFiles + KEY.ctrlShiftJ, 'files to include');
			assert.ok(!text(app).includes(' 3: '), 'without a new terminal');
			await app.press(KEY.f6 + KEY.ctrlShiftJ, /▎ 3: /, 'from the editor');
			await app.press(run('sleep 100'), '3: sleep');
			await app.press(KEY.ctrlShiftW, hasNot(app, ' 3: '), 'Ctrl+Shift+W closes the terminal together with the running program');
			await app.press(KEY.ctrlShiftW + KEY.ctrlShiftW, hasNot(app, 'TERMINAL'), 'after the last one the panel disappears');
		}));

	it('shell shortcuts go to the shell, and window commands from the VS Code list work', () =>
		withApp(files, async app => {
			await open(app);
			await app.press('jeden dwa' + KEY.ctrl('w') + 'trzy', 'jeden trzy', 'Ctrl+W deletes a word');
			await app.press(KEY.ctrl('c'), PROMPT);
			await app.press(run('cat; echo ko""niec'), '1: cat');
			await app.press(KEY.ctrl('d'), 'koniec', "Ctrl+D ends the program's input");
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, /1 {2}dwa/, 'Ctrl+P opens a file');
			await app.press(KEY.ctrlBacktick + KEY.showExplorer + KEY.down + KEY.enter, 'Ln 1, Col 1', 'Ctrl+Shift+E has no code for the shell');
		}));

	it('has several terminals', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('echo pier""wszy'), 'pierwszy');
			await app.press(KEY.newTerminal, /▎ 2: /);
			await app.press(run('echo dru""gi'), 'drugi');
			await app.press(KEY.nextTab, 'pierwszy', 'after the last one comes the first');
			await app.press(KEY.f1 + 'kill the active' + KEY.enter, 'drugi');
			await app.press(run('exit'), hasNot(app, 'TERMINAL'), 'after the last one the panel disappears');
			await app.press(KEY.ctrlJ + run('exit 3'), /code: 3\./);
		}));

	it("a program's sequences do not reach the user's terminal", () =>
		withApp(files, async app => {
			await open(app);
			app.output = '';
			await app.press(run("printf '\\033]0;tytul\\007\\033]52;c;c2VrcmV0\\007\\033[?1049h\\033[?1000h\\033[5;3Hkot'"), /│ {2}kot/);
			// The echo of the command contains only the text `\033`, not the ESC character.
			for (const sequence of ['\x1b]0;', '\x1b]52', '\x1b[?1049', '\x1b[?1000']) {
				assert.ok(!app.output.includes(sequence), JSON.stringify(sequence));
			}
		}));

	it('scrolls and clears the content', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('i=1; while [ $i -le 60 ]; do echo w$i.; i=$((i+1)); done'), 'w60.');
			await app.press(KEY.pageUp + KEY.pageUp, hasNot(app, 'w60.'), 'Ctrl+Shift+[');
			await app.press(KEY.pageDown.repeat(3), 'w60.');
			await app.press('\x1b[1;2H', /w1\./, 'Shift+Home');
			await app.press('x', 'w60.', 'typing goes back to the end');
			await app.press(KEY.f1 + 'terminal clear' + KEY.enter, hasNot(app, 'w60.'));
		}));

	it("pastes from the terminal and from the program's clipboard", () =>
		withApp(files, async app => {
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.shiftRight.repeat(3) + KEY.ctrl('c'), '3 selected');
			await app.press(KEY.ctrlJ, PROMPT);
			await app.press('echo ' + '\x1b[118;6u' + KEY.paste('-wklejone'), 'echo dwa-wklejone');
			await app.press(KEY.enter, /│dwa-wklejone/);
		}));

	it('adjusts its size and works in the smallest window', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(KEY.f1 + 'toggle maximized' + KEY.enter, () => app.tabs.includes('TERMINAL'), 'panel at full height');
			await app.press(run('stty size'), /│27 66/);
			app.resize(30, 8);
			// A new layout, not just a new emulator size: only then does the program know about the change.
			await app.until(/EXPLORER │ TERMINAL/);
			await app.press(run('stty size'), /│5 15/);
			await app.press(KEY.f6 + KEY.f6, 'Show All', 'focus in the editor restores the layout');
		}));

	it('ends the shell on exit', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('echo "<$$>"'), /<\d+>/);
			const pid = Number(/<(\d+)>/.exec(text(app))![1]);
			app.send(KEY.ctrl('q'));
			await app.exited();
			assert.equal(app.exitCode, 0);
			// The system ends the shell once its terminal is gone, so the shell may outlive the program for a moment.
			await app.until(() => !isRunning(pid), 'the end of the shell');
		}));
});
