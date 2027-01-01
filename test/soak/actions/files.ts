/** Creating, saving, renaming, moving and deleting files. */
import * as path from 'node:path';
import { KEY, MOUSE } from '../../e2e/harness.js';
import { check, checkEqual, defineActions, type Session } from '../session.js';

const NEW_FILE = KEY.ctrl('k') + 'n',
	NEW_FOLDER = KEY.ctrl('k') + 'N';
/** The first item of the tree, and one step up, which selects the root folder. */
const SELECT_ROOT = [KEY.home, KEY.up];
const WATCH_START_MS = 1_000;

const typeLines = (lines: readonly string[]): string[] => lines.flatMap((line, i) => (i ? [KEY.enter, line] : [line])).filter(Boolean);
const newLines = ({ project, random }: Session): string[] => Array.from({ length: random.int(1, 6) }, () => project.line());
const isGone =
	({ project }: Session, file: string) =>
	(): boolean =>
		!project.exists(file);

export const FILE_ACTIONS = defineActions([
	{
		name: 'files: create a file and write in it',
		weight: 12,
		run: async session => {
			const { project, user } = session,
				name = project.newFileName(),
				file = `${project.newFolder()}/${name}`,
				lines = newLines(session);
			await session.goToExplorer();
			await user.press(
				[...SELECT_ROOT, NEW_FILE, file, KEY.enter],
				() => user.activeTab === name && project.exists(file),
				`new file ${file}`,
			);
			await user.send(...typeLines(lines));
			await session.save(file, session.saved(lines.join('\n')));
		},
	},
	{
		name: 'files: create a folder',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				folder = `src/folder-${project.number()}`;
			await session.goToExplorer();
			await user.press([...SELECT_ROOT, NEW_FOLDER, folder, KEY.enter], () => project.exists(folder), `new folder ${folder}`);
		},
	},
	{
		name: 'files: write in an untitled file and save it under a name',
		weight: 4,
		run: async session => {
			const { project, user } = session,
				name = project.newFileName('txt'),
				lines = newLines(session);
			await user.press(KEY.ctrl('n'), /▎Untitled-\d+ /);
			await user.send(...typeLines(lines));
			await user.press(KEY.ctrl('s'), 'Save As');
			await user.press([name, KEY.enter], () => user.activeTab === name, `${name} on the active tab`);
			const file = project.files.find(candidate => path.basename(candidate) === name);
			check(file !== undefined, `${name} is in the project`);
			await session.untilContent(file, session.saved(lines.join('\n')));
		},
	},
	{
		name: 'files: rename an open file',
		weight: 5,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				name = project.newFileName(path.extname(file).slice(1)),
				target = path.join(path.dirname(file), name),
				content = project.read(file);
			await session.open(file);
			await session.goToExplorer();
			await user.press([KEY.f2, KEY.ctrl('a'), name, KEY.enter], () => user.activeTab === name, `tab ${name}`);
			await user.until(isGone(session, file), `${file} has disappeared`);
			checkEqual(project.read(target), content, 'the content is the same after renaming');
		},
	},
	{
		name: 'files: copy and paste in the Explorer',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				before = new Set(project.files);
			await session.open(file);
			await session.goToExplorer();
			await user.send(KEY.ctrl('c'), KEY.ctrl('v'));
			await session.eventually(() => project.files.some(name => !before.has(name)), 'copy of a file');
			const copy = project.files.find(name => !before.has(name))!;
			check(/ copy( \d+)?\./.test(copy), `name of the copy: ${copy}`);
			checkEqual(project.read(copy), project.read(file), 'the copy has the same content');
		},
	},
	{
		name: 'files: move to the root folder',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable.filter(name => name.includes('/'))),
				name = path.basename(file),
				content = project.read(file);
			if (project.exists(name)) {
				return;
			}
			await session.open(file);
			await session.goToExplorer();
			await user.press(
				[KEY.ctrl('x'), ...SELECT_ROOT, KEY.ctrl('v')],
				() => project.exists(name) && !project.exists(file),
				`${name} in the root`,
			);
			checkEqual(project.read(name), content, 'the content is the same after moving');
		},
	},
	{
		name: 'files: drag to a folder with the mouse',
		weight: 3,
		run: async session => {
			const { project, user } = session,
				name = project.newFileName(),
				row = (text: RegExp): number => user.app.screen.findIndex((line, y) => y > 2 && text.test(line.slice(4, 34)));
			project.write(name, 'do przeniesienia\n');
			await session.open(name);
			await session.goToExplorer();
			const fileRow = (): number => row(new RegExp(` ${name.slice(0, 14)}`)),
				folderRow = (): number => row(/^ *[›⌄] docs\b/);
			await user.until(() => fileRow() > 0, `${name} in the tree`);
			if (folderRow() < 0) {
				// The tree is longer than the window, and this file is far from the folder.
				return;
			}
			const target = `docs/${name}`;
			await user.send(MOUSE.select({ x: 10, y: fileRow() }, { x: 10, y: folderRow() }));
			if (session.settings['explorer.confirmDragAndDrop'] !== false) {
				await user.press([], 'Are you sure you want to move');
				await user.send(KEY.enter);
			}
			await user.until(() => project.exists(target) && !project.exists(name), `${name} in docs`);
		},
	},
	{
		name: 'files: delete',
		weight: 7,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable);
			await session.open(file);
			await session.goToExplorer();
			await user.press(KEY.delete, '[Delete]');
			// A name with a space may be split between two lines.
			check(user.has(`'${path.basename(file).split(' ')[0]}`), `the question is about ${file}`);
			await user.press(KEY.enter, isGone(session, file), `${file} has disappeared`);
			await user.until(() => user.activeTab !== path.basename(file), 'closed tab');
		},
	},
	{
		name: 'files: see a change made by another program',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				line = `zmiana z zewnątrz ${project.number()}`;
			await session.open(file);
			await user.press(KEY.ctrlHome, 'Ln 1, Col 1');
			// The program starts watching a file after opening it, and a burst would change the file before that.
			await new Promise(resolve => setTimeout(resolve, WATCH_START_MS));
			project.write(file, `${line}\n${project.read(file)}`);
			await user.until(line, 'the new content in the editor');
			check(session.user.isSaved, 'the tab has no unsaved changes');
		},
	},
	{
		name: 'files: overwrite a file changed by another program',
		weight: 2,
		expects: /content of the file is newer|File Modified Since|files\.writeFile failed/i,
		run: async session => {
			const { project, random, user } = session;
			if (session.isAutoSaved) {
				return;
			}
			const file = random.pick(project.editable),
				before = project.read(file);
			await session.open(file);
			await user.press([KEY.ctrlHome, 'moje'], /●/);
			// Always longer than before, because VS Code does not notice a change that leaves the length of the file the same.
			project.write(file, `${before}cudze\n`);
			await user.press(KEY.ctrl('s'), '[Overwrite]');
			await user.send(KEY.enter);
			await session.untilContent(file, session.saved(`moje${before}`));
		},
	},
	{
		name: 'files: open several, switch between them and close them',
		weight: 4,
		run: async session => {
			const { project, random, user } = session,
				opened = new Set<string>();
			await session.closeAll();
			for (let i = 0; i < 3; i++) {
				const file = random.pick(project.editable);
				await session.open(file);
				opened.add(file);
			}
			checkEqual(session.tabCount, opened.size, 'the number of tabs');
			if (opened.size > 1) {
				const active = user.activeTab;
				await user.press(KEY.nextTab, () => user.activeTab !== active, 'the next tab');
				await user.press(KEY.previousTab, () => user.activeTab === active, 'the previous tab');
				await user.press(KEY.alt('1'), () => /^.{0,60}│▎/.test(user.app.tabs) || user.activeTab !== undefined, 'the first tab');
				await user.press(KEY.ctrl('k') + KEY.shiftRight, () => session.tabCount === opened.size, 'the tab moved to the right');
			}
			await user.press(KEY.ctrl('w'), () => session.tabCount === opened.size - 1, 'closed tab');
			await session.closeAll();
		},
	},
]);
