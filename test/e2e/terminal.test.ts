import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { KEY, withApp, type App } from './harness.js';

const files = { 'a.txt': 'raz\n', 'b.txt': 'dwa\n' };
const text = (app: App): string => app.screen.join('\n');
const has = (app: App, value: string | RegExp) => (): boolean =>
	typeof value === 'string' ? text(app).includes(value) : value.test(text(app));
const hasNot = (app: App, value: string | RegExp) => (): boolean => !has(app, value)();
/** Otwiera panel i czeka na znak zachęty. */
const open = async (app: App): Promise<void> => {
	await app.until('a.txt');
	await app.press(KEY.ctrlJ, /│\$ +$/, 'znak zachęty');
};
const run = (command: string): string => command + KEY.enter;

describe('terminal', { concurrency: 4 }, () => {
	it('uruchamia polecenia w otwartym katalogu i pokazuje kolory', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('ls'), /a\.txt\s+b\.txt/);
			await app.press(run("printf '\\033[31mczer''wony\\033[0m zwykły'"), 'czerwony zwykły');
			const y = app.screen.findIndex(line => line.includes('czerwony zwykły')),
				x = app.screen[y]!.indexOf('czerwony');
			assert.notEqual(app.color(x, y).fg, app.color(x + 9, y).fg);
			await app.press(run('sleep 100'), '1: sleep', 'karta pokazuje działający program');
			await app.press(KEY.ctrl('c') + run('echo prze""rwane'), 'przerwane');
		}));

	it('przełącza panel i fokus', () =>
		withApp(files, async app => {
			await app.press(KEY.ctrl('p') + 'a.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.ctrlJ, /│\$ +$/, 'znak zachęty');
			await app.press(KEY.f6 + KEY.f6 + 'X', /1 {2}Xraz/, 'panel, pasek boczny, edytor');
			await app.press(KEY.ctrlBacktick + 'echo te""raz' + KEY.enter, 'teraz', 'widoczny terminal dostaje fokus');
			await app.press(KEY.ctrlBacktick, hasNot(app, 'TERMINAL'), 'z fokusem chowa się');
			await app.press('Y', /1 {2}XYraz/);
			await app.press(KEY.ctrlJ, 'teraz', 'powłoka działała w tle');
			await app.press(KEY.ctrlJ, hasNot(app, 'TERMINAL'));
		}));

	it('skróty powłoki trafiają do niej, a polecenia okna z listy VS Code działają', () =>
		withApp(files, async app => {
			await open(app);
			await app.press('jeden dwa' + KEY.ctrl('w') + 'trzy', 'jeden trzy', 'Ctrl+W usuwa słowo');
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, /1 {2}dwa/, 'Ctrl+P otwiera plik');
			await app.press(KEY.ctrlBacktick + KEY.showExplorer + KEY.down + KEY.enter, 'Ln 1, Col 1', 'Ctrl+Shift+E nie ma kodu dla powłoki');
		}));

	it('ma kilka terminali', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('echo pier""wszy'), 'pierwszy');
			await app.press(KEY.newTerminal, /▎ 2: /);
			await app.press(run('echo dru""gi'), 'drugi');
			await app.press(KEY.nextTab, 'pierwszy', 'za ostatnim jest pierwszy');
			await app.press(KEY.f1 + 'kill the active' + KEY.enter, 'drugi');
			await app.press(run('exit'), hasNot(app, 'TERMINAL'), 'po ostatnim panel znika');
			await app.press(KEY.ctrlJ + run('exit 3'), /code: 3\./);
		}));

	it('sekwencje programu nie trafiają do terminala użytkownika', () =>
		withApp(files, async app => {
			await open(app);
			app.output = '';
			await app.press(run("printf '\\033]0;tytul\\007\\033]52;c;c2VrcmV0\\007\\033[?1049h\\033[?1000h\\033[5;3Hkot'"), /│ {2}kot/);
			// Echo polecenia zawiera tylko tekst `\033`, a nie znak ESC.
			for (const sequence of ['\x1b]0;', '\x1b]52', '\x1b[?1049', '\x1b[?1000']) {
				assert.ok(!app.output.includes(sequence), JSON.stringify(sequence));
			}
		}));

	it('przewija i czyści treść', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('i=1; while [ $i -le 60 ]; do echo w$i.; i=$((i+1)); done'), 'w60.');
			await app.press(KEY.pageUp + KEY.pageUp, hasNot(app, 'w60.'), 'Ctrl+Shift+[');
			await app.press(KEY.pageDown.repeat(3), 'w60.');
			await app.press('\x1b[1;2H', /w1\./, 'Shift+Home');
			await app.press('x', 'w60.', 'pisanie wraca na koniec');
			await app.press(KEY.f1 + 'terminal clear' + KEY.enter, hasNot(app, 'w60.'));
		}));

	it('wkleja z terminala i ze schowka programu', () =>
		withApp(files, async app => {
			await app.press(KEY.ctrl('p') + 'b.txt' + KEY.enter, 'Ln 1, Col 1');
			await app.press(KEY.shiftRight.repeat(3) + KEY.ctrl('c'), '3 selected');
			await app.press(KEY.ctrlJ, /│\$ +$/, 'znak zachęty');
			await app.press('echo ' + '\x1b[118;6u' + KEY.paste('-wklejone'), 'echo dwa-wklejone');
			await app.press(KEY.enter, /│dwa-wklejone/);
		}));

	it('dopasowuje rozmiar i działa w najmniejszym oknie', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(KEY.f1 + 'toggle maximized' + KEY.enter, () => app.screen[0]!.includes('TERMINAL'), 'panel na całą wysokość');
			await app.press(run('stty size'), /│28 66/);
			app.resize(30, 8);
			await app.until(() => app.screen.length === 8 && app.screen[0]!.includes('TERMINAL'));
			await app.press(run('stty size'), /│6 15/);
			await app.press(KEY.f6 + KEY.f6, 'Show All', 'fokus w edytorze przywraca układ');
		}));

	it('przy wyjściu kończy powłokę', () =>
		withApp(files, async app => {
			await open(app);
			await app.press(run('echo "<$$>"'), /<\d+>/);
			const pid = Number(/<(\d+)>/.exec(text(app))![1]);
			app.send(KEY.ctrl('q'));
			await app.exited();
			assert.equal(app.exitCode, 0);
			assert.throws(() => process.kill(pid, 0), /ESRCH/);
		}));
});
