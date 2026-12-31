/** The window itself: its size, menus and parts; and the ways in which the program ends. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { KEY, MOUSE } from '../../e2e/harness.js';
import { ESCAPE } from '../user.js';
import { check, defineActions } from '../session.js';

const MENUS = [
	['File', 'New File...'],
	['Edit', 'Undo'],
	['Selection', 'Select All'],
] as const;
const SMALL_WINDOW = [80, 24] as const,
	CLEAR_SCREEN = '\x1b[2J';

export const WINDOW_ACTIONS = defineActions([
	{
		name: 'window: resize the terminal',
		weight: 3,
		run: async session => {
			const { user } = session,
				{ cols, rows } = user.app.size;
			for (const size of [SMALL_WINDOW, [cols, rows] as const]) {
				session.resize(...size);
				// The program clears the screen only after it notices the change.
				await user.until(() => user.app.output.includes(CLEAR_SCREEN) && user.app.status.trim() !== '', `window ${size.join('×')}`);
			}
		},
	},
	{
		name: 'window: browse the menus',
		weight: 3,
		run: async session => {
			const { user } = session;
			for (const [name, item] of MENUS) {
				await user.press(MOUSE.click({ x: user.app.screen[0]!.indexOf(` ${name} `) + 1, y: 0 }), item);
				await user.press([KEY.down, KEY.down], item);
				await user.press(ESCAPE, () => !user.has(`│ ${item}`), 'closed menu');
			}
		},
	},
	{
		name: 'window: hide and show the side bar, go through the parts',
		weight: 3,
		run: async session => {
			const { user } = session,
				isVisible = (): boolean => /EXPLORER|SEARCH|SOURCE CONTROL/.test(user.app.tabs),
				before = isVisible();
			await user.press(KEY.ctrl('b'), () => isVisible() !== before, 'the side bar');
			await user.press(KEY.ctrl('b'), () => isVisible() === before, 'the side bar again');
			await user.press([KEY.f6, KEY.f6, KEY.f6], () => true);
		},
	},
	{
		name: 'window: try things that are not possible',
		weight: 1,
		expects: /File not found|enter a path that exists|command failed/i,
		run: async session => {
			const { user } = session;
			await user.press([KEY.f1, 'nie ma takiego polecenia'], 'No matching commands');
			await user.press(ESCAPE, () => !user.has('No matching commands'));
			await user.press([KEY.ctrl('o'), 'brak.txt', KEY.enter], 'Please enter a path that exists.');
			await user.press([ESCAPE, ESCAPE], () => !user.has('Please enter a path that exists.'));
		},
	},
]);

/** One of them ends every session. */
export const ENDINGS = defineActions([
	{
		name: 'end: quit',
		weight: 6,
		endsSession: true,
		run: async session => {
			await session.closeAll();
			await session.user.send(KEY.ctrl('q'));
			await session.exited();
			check(session.exitCode === 0, `exit code ${session.exitCode}`);
		},
	},
	{
		name: 'end: quit without saving a new file',
		weight: 2,
		endsSession: true,
		run: async session => {
			const { user } = session;
			await session.closeAll();
			await user.press([KEY.ctrl('n'), 'do porzucenia'], /▎Untitled-\d+ ●/);
			await user.press(KEY.ctrl('q'), "Don't Save");
			await user.send(KEY.tab, KEY.enter);
			await session.exited();
			check(session.exitCode === 0, `exit code ${session.exitCode}`);
		},
	},
	{
		name: 'end: the connection drops with unsaved changes',
		weight: 2,
		endsSession: true,
		run: async session => {
			const { project, user } = session,
				text = `niezapisane-${project.number()}`;
			await session.closeAll();
			await user.press([KEY.ctrl('n'), text], new RegExp(` {2}${text} *$`));
			session.kill('SIGHUP');
			await session.exited();
			const copies = fs
				.readdirSync(session.recoveryFolder, { recursive: true, encoding: 'utf8' })
				.filter(name => path.basename(name) === 'content')
				.map(name => fs.readFileSync(path.join(session.recoveryFolder, name), 'utf8'));
			check(copies.includes(text), 'the unsaved text is in the recovery folder');
		},
	},
	{
		name: 'end: the server is killed',
		weight: 1,
		endsSession: true,
		expects: /server exited|server has stopped|remote-connection|connect E/i,
		run: async session => {
			const { user } = session,
				server = session.serverPid;
			check(server !== undefined, 'the server is running');
			await session.closeAll();
			process.kill(server, 'SIGKILL');
			await user.press([], 'The term-code server has stopped');
			await user.send(ESCAPE, KEY.ctrl('q'));
			await session.exited();
			check(session.exitCode === 0, `exit code ${session.exitCode}`);
		},
	},
]);
