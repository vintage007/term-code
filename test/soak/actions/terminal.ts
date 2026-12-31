/** The terminal panel. The shell starts with a short prompt, which the tester writes to its startup file. */
import { KEY } from '../../e2e/harness.js';
import { check, defineActions, type Session } from '../session.js';

/**
 * An empty prompt in the panel. After `Ctrl+C` we must wait for it, because the shell discards characters typed at the same moment. A
 * message in the corner of the window may cover the rest of the line.
 */
const PROMPT = /│\$ *([┌│└].*)?$/;
const open = ({ user }: Session): Promise<void> =>
	user.press(KEY.ctrlJ, () => user.has('TERMINAL') && user.has(PROMPT), 'prompt in the terminal');

export const TERMINAL_ACTIONS = defineActions([
	{
		name: 'terminal: run commands',
		weight: 8,
		run: async session => {
			const { project, user } = session,
				number = project.number();
			await open(session);
			// The quotes keep the typed command from looking like its result.
			await user.press([`echo wy""nik-$((${number}+1000))`, KEY.enter], `wynik-${number + 1_000}`);
			await user.press(['git log --oneline | head -3', KEY.enter], /│[0-9a-f]{7,} /);
			await user.press(['ls -la | head -2', KEY.enter], /│total \d+/);
		},
	},
	{
		name: 'terminal: create a file and open it in the editor',
		weight: 4,
		run: async session => {
			const { project, user } = session,
				file = `docs/terminal-${project.number()}.txt`;
			await open(session);
			await user.press([`echo z terminala > ${file}`, KEY.enter], () => project.exists(file), `file ${file}`);
			await session.open(file);
			await user.until(/ {2}z terminala *$/);
		},
	},
	{
		name: 'terminal: a lot of output, scrolling and clearing',
		weight: 3,
		run: async session => {
			const { user } = session;
			await open(session);
			await user.press(['seq 1 20000; echo go""towe', KEY.enter], /│gotowe/);
			await user.press(KEY.pageUp.repeat(3), () => !user.has(/│gotowe/), 'earlier output');
			await user.press(KEY.pageDown.repeat(4), /│gotowe/);
			await session.run('Terminal: Clear', () => !user.has(/│gotowe/));
		},
	},
	{
		name: 'terminal: interrupt a running program',
		weight: 3,
		run: async session => {
			const { user } = session;
			await open(session);
			await user.press(['clear', KEY.enter], PROMPT);
			await user.press(['sleep 1000', KEY.enter], /\d: sleep/);
			await user.press(KEY.ctrl('c'), () => !user.has(/\d: sleep/) && user.has(PROMPT), 'interrupted program');
			await user.press(['echo da""lej', KEY.enter], /│dalej/);
		},
	},
	{
		name: 'terminal: open another one and close it',
		weight: 3,
		run: async session => {
			const { user } = session;
			await open(session);
			const count = (): number => user.app.screen.find(line => line.includes('TERMINAL'))?.match(/ \d+: /g)?.length ?? 0,
				before = count();
			await session.run('Terminal: Create New Terminal', () => count() === before + 1 && user.has(PROMPT), 'another terminal');
			await session.run('View: Toggle Maximized Panel', () => user.has(PROMPT));
			await session.run('View: Toggle Maximized Panel', () => user.has(PROMPT));
			await session.run('Terminal: Kill the Active Terminal Instance', () => count() === before, 'closed terminal');
			check(user.has('TERMINAL'), 'the first terminal is still open');
		},
	},
]);
