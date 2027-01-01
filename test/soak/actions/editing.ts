/** Editor commands. Each starts from a known content, so the expected result is known exactly. */
import { KEY, MOUSE } from '../../e2e/harness.js';
import { check, checkEqual, defineActions, type Action, type Session } from '../session.js';

const COMMENT = '\x1f',
	MOVE_LINE_DOWN = '\x1b[1;3B',
	SELECT_NEXT_OCCURRENCE = KEY.ctrl('k') + 'd';
const LARGE_LINES = 5_000;
/** Clicks at the same place less than 400 ms apart count as one series. */
const MULTI_CLICK_MS = 450;

interface Edit {
	readonly name: string;
	readonly extension?: string;
	readonly before: string;
	readonly after: string | ((session: Session) => string);
	readonly run: (session: Session) => Promise<void>;
}
const keys =
	(...sent: string[]) =>
	({ user }: Session): Promise<void> =>
		user.send(...sent);

const EDITS: readonly Edit[] = [
	{ name: 'delete a line', before: 'raz\ndwa\ntrzy\n', after: 'raz\ntrzy\n', run: keys(KEY.down, KEY.ctrl('d')) },
	{ name: 'move a line down', before: 'raz\ndwa\ntrzy\n', after: 'dwa\nraz\ntrzy\n', run: keys(MOVE_LINE_DOWN) },
	{ name: 'comment a line', extension: 'ts', before: 'const a = 1;\n', after: '// const a = 1;\n', run: keys(COMMENT) },
	{
		name: 'copy and paste',
		before: 'raz dwa\n',
		after: 'raz dwaraz\n',
		run: keys(KEY.shiftRight.repeat(3), KEY.ctrl('c'), KEY.end, KEY.ctrl('v')),
	},
	{
		name: 'cut and paste',
		before: 'raz dwa\n',
		after: 'dwaraz \n',
		run: keys(KEY.shiftRight.repeat(4), KEY.ctrl('x'), KEY.end, KEY.ctrl('v')),
	},
	{
		name: 'change all the same words with many cursors',
		before: 'kot pies kot\nkot\n',
		after: 'lis pies lis\nlis\n',
		run: keys(SELECT_NEXT_OCCURRENCE, SELECT_NEXT_OCCURRENCE, SELECT_NEXT_OCCURRENCE, 'lis'),
	},
	{
		name: 'undo and redo',
		before: 'raz\n',
		after: 'dwaraz\n',
		run: async ({ user }) => {
			await user.press('dwa', / dwaraz/);
			await user.press(KEY.ctrl('z'), / {2}raz/);
			await user.press(KEY.ctrl('y'), / dwaraz/);
		},
	},
	{
		name: 'indent the selected lines',
		before: 'raz\ndwa',
		after: ({ settings }) => {
			const size = settings['editor.tabSize'],
				indent = settings['editor.insertSpaces'] === false ? '\t' : ' '.repeat(typeof size === 'number' ? size : 4);
			return `${indent}raz\n${indent}dwa`;
		},
		run: keys(KEY.ctrl('a'), KEY.tab),
	},
	{
		name: 'replace in the file',
		before: 'kot i kot\nkotek\n',
		after: 'lis i lis\nlisek\n',
		run: async ({ user }) => {
			await user.press([KEY.ctrl('f'), KEY.ctrl('a'), 'kot', KEY.ctrl('h'), KEY.ctrl('a'), 'lis'], / of 3/);
			await user.press([KEY.tab.repeat(6), KEY.enter], 'lisek');
		},
	},
	{
		name: 'a command from the palette',
		before: 'zażółć gęślą\n',
		after: 'ZAŻÓŁĆ GĘŚLĄ\n',
		run: async session => {
			await session.user.send(KEY.ctrl('a'));
			await session.run('Transform to Uppercase', 'ZAŻÓŁĆ');
		},
	},
	{
		name: 'sort lines',
		before: 'trzy\nraz\ndwa',
		after: 'dwa\nraz\ntrzy',
		run: async session => {
			await session.user.send(KEY.ctrl('a'));
			await session.run('Sort Lines Ascending', / {2}dwa *$/);
		},
	},
	{
		name: 'select a word with the mouse and type over it',
		before: 'raz srodek dwa\n',
		after: 'raz inny dwa\n',
		run: async ({ user }) => {
			// The same click as a moment ago would be the third one in a row, and that selects the whole line.
			await new Promise(resolve => setTimeout(resolve, MULTI_CLICK_MS));
			await user.press(MOUSE.doubleClick(user.app.find('srodek', 1)), '(6 selected)');
			await user.send('inny');
		},
	},
	{
		name: 'paste a large text',
		before: '',
		after: Array.from({ length: LARGE_LINES }, (_, i) => `wklejony wiersz ${i}`).join('\n'),
		run: async ({ user }) => {
			const text = Array.from({ length: LARGE_LINES }, (_, i) => `wklejony wiersz ${i}`).join('\n');
			await user.press(KEY.paste(text), `Ln ${LARGE_LINES}, Col`);
		},
	},
];

export const EDITING_ACTIONS = defineActions([
	{
		name: 'editing: add a line to a file',
		weight: 14,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				before = project.read(file),
				line = project.line();
			await session.open(file);
			// `Escape` closes suggestions of the indentation: the new line starts at the beginning.
			await user.send(KEY.ctrlHome, line, KEY.enter);
			await session.save(file, session.saved(`${line}\n${before}`));
		},
	},
	{
		name: 'editing: undo in a file that was closed and opened again',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				before = project.read(file),
				line = project.line();
			await session.open(file);
			await user.send(KEY.ctrlHome, line, KEY.enter);
			await session.save(file, session.saved(`${line}\n${before}`));
			const shown = user.activeTab;
			await user.press(KEY.ctrl('w'), () => user.activeTab !== shown, 'closed file');
			await session.open(file);
			// There is nothing to undo, so only the letter typed after that and deleted again shows that the program still works.
			await user.send(KEY.ctrl('z'), KEY.ctrlHome);
			await user.press('X', () => !user.isSaved, 'changed file');
			await user.press(KEY.backspace + KEY.ctrl('s'), () => user.isSaved, 'saved file');
			checkEqual(project.read(file), session.saved(`${line}\n${before}`), 'the content of the file');
		},
	},
	...EDITS.map(({ name, extension = 'txt', before, after, run }): Action => ({
		name: `editing: ${name}`,
		weight: 2,
		run: async session => {
			const { project, user } = session,
				file = `docs/${project.newFileName(extension)}`,
				expected = typeof after === 'string' ? after : after(session);
			project.write(file, before);
			await session.open(file);
			await user.press(KEY.ctrlHome, 'Ln 1, Col 1');
			await run(session);
			await session.save(file, session.saved(expected));
		},
	})),
	{
		name: 'editing: move around a long file',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				line = random.int(100, 2_900),
				current = (): number => Number(/Ln (\d+)/.exec(user.app.status)?.[1]),
				before = project.read('docs/long.txt');
			await session.open('docs/long.txt');
			await user.press([KEY.ctrl('p'), `long.txt:${line}`, KEY.enter], `Ln ${line}, Col 1`);
			await user.press(KEY.pageDown, () => current() > line + 10, 'page down');
			await user.press(KEY.pageUp.repeat(2), () => current() < line, 'page up');
			await user.press(MOUSE.wheelDown({ x: 60, y: 12 }).repeat(random.int(3, 40)), () => true);
			await user.press(KEY.ctrlEnd, 'Ln 3001, Col 1');
			await user.press(KEY.ctrlHome, 'Ln 1, Col 1');
			checkEqual(project.read('docs/long.txt'), before, 'moving around changes nothing');
			check(session.user.isSaved, 'no unsaved changes');
		},
	},
]);
