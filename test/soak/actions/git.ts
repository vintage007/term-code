/** Work with Git: commits, branches, the server, conflicts and history. Every result is checked in the repository itself. */
import * as path from 'node:path';
import { KEY, MOUSE } from '../../e2e/harness.js';
import { check, checkEqual, defineActions, type Session } from '../session.js';

const OPEN_GIT = KEY.ctrl('k') + 'g',
	OPEN_HISTORY = KEY.ctrl('k') + 'h';
/** The header of a group on the list of changes. The signs that stage and discard may stand before the number. */
const group = (name: string, count: number): RegExp => new RegExp(`⌄ ${name} [^│]*\\b${count} *│`);
const CHANGES = /⌄ (Staged |Merge )?Changes [^│]*\d+ *│/;
const MESSAGE_FIELD = { x: 8, y: 2 };
const MAIN = 'main',
	/** The colleague and the "person" change the same line of it. Other actions leave it alone. */
	SHARED = 'config/shared.txt';

const isOnBranch =
	({ user }: Session, branch: string) =>
	(): boolean =>
		new RegExp(`⎇ ${branch}(?![\\w-])`).test(user.app.status);
/** The status bar shortens a longer message, so the whole of it is checked in the repository. */
const shows = (result: string): string => result.slice(0, 'Committed: Zmia'.length);
const head = ({ project }: Session): string => project.git('rev-parse', 'HEAD');
const unpushed = ({ project }: Session): number => Number(project.git('rev-list', '--count', `origin/${MAIN}..HEAD`));
const localBranches = ({ project }: Session): string[] => project.git('branch', '--format=%(refname:short)').split('\n');

/** Changes something, if there is nothing to commit yet. */
function ensureChange({ project, random }: Session): void {
	if (!project.status.length) {
		const file = random.pick(project.editable);
		project.write(file, `${project.line()}\n${project.read(file)}`);
	}
}

/** Types the message of the next commit. The field is below the header of the side bar. */
async function describe({ user }: Session, message: string): Promise<void> {
	await user.press([MOUSE.click(MESSAGE_FIELD), KEY.ctrl('a'), message], message);
}
/** Selects a file on the list of changes with the mouse, which also shows what has changed in it. */
async function selectChange({ user }: Session, file: string): Promise<void> {
	const name = path.basename(file),
		// A narrow side bar shortens the name.
		start = name.slice(0, 12),
		row = (): number => user.app.screen.findIndex((line, y) => y > MESSAGE_FIELD.y && line.slice(4).trimStart().startsWith(start));
	await user.until(() => row() > 0, `${name} on the list of changes`);
	await user.press(MOUSE.click({ x: 8, y: row() }), () => user.activeTab?.startsWith(name) === true, `comparison of ${name}`);
}

/** Commits everything from the view of changes. */
async function commitAll(session: Session, message = `Zmiana ${session.project.number()}`): Promise<string> {
	const { project, user } = session;
	ensureChange(session);
	await user.press(OPEN_GIT, CHANGES, 'list of changes');
	await describe(session, message);
	await session.run('Git: Commit All', shows(`Committed: ${message}`));
	checkEqual(project.lastMessage, message, 'the message of the last commit');
	checkEqual(project.status, [], 'nothing is left to commit');
	return message;
}

/** Leaves no uncommitted changes, so that the next step concerns only what it makes itself. */
async function ensureClean(session: Session): Promise<void> {
	if (session.project.status.length) {
		await commitAll(session);
	}
}

async function goTo(session: Session, branch: string): Promise<void> {
	const { project, user } = session;
	if (project.branch !== branch) {
		await ensureClean(session);
		await session.run('Git: Checkout to...', 'Create new branch...');
		await user.press([branch, KEY.enter], isOnBranch(session, branch), `branch ${branch}`);
		checkEqual(project.branch, branch, 'the current branch');
	}
}

/** Pulls and joins the commits from both sides with a merge. */
async function pull(session: Session, expected: string | (() => boolean)): Promise<void> {
	const { user } = session,
		isDiverged = unpushed(session) > 0;
	await session.run('Git: Pull', isDiverged ? 'have new commits' : expected);
	if (isDiverged) {
		await user.press(KEY.enter, expected);
	}
}

/** Makes a conflict in the shared file and pulls it. */
async function pullConflict(session: Session): Promise<string> {
	const { project, user } = session;
	await goTo(session, MAIN);
	await ensureClean(session);
	if (project.exists(SHARED)) {
		// Both sides must start from the same version.
		await syncWithServer(session);
	}
	const mine = `moja wersja ${project.number()}\n`;
	project.write(SHARED, mine);
	await commitAll(session);
	project.pushAsColleague(SHARED, `wersja kolegi ${project.number()}\n`);
	await pull(session, () => user.app.status.includes('(Merging)'));
	return mine;
}

async function syncWithServer(session: Session): Promise<void> {
	const { project, user } = session;
	const isAsking = (): boolean => user.has('have new commits') || user.has('Synchronized');
	// The first question depends on the setting `git.confirmSync`.
	await session.run('Git: Sync', () => user.has('pull and push commits from') || isAsking(), 'the course of the sync');
	if (user.has('pull and push commits from')) {
		await user.press(KEY.enter, isAsking, 'the end of the sync');
	}
	if (user.has('have new commits')) {
		await user.press(KEY.enter, 'Synchronized');
	}
	checkEqual(project.git('rev-parse', `origin/${MAIN}`), head(session), 'the server has the same commit');
}

/** Done at the beginning of every project, because without it the program does not run Git. */
const START = defineActions([
	{
		name: 'git: trust the repository',
		weight: 0,
		run: async session => {
			await session.user.press(OPEN_GIT, 'Do you trust');
			await session.user.press(KEY.enter, isOnBranch(session, MAIN), 'branch after the approval');
		},
	},
]);
export const TRUST = START[0];

export const GIT_ACTIONS = defineActions([
	{
		name: 'git: commit all changes',
		weight: 12,
		run: async session => {
			await commitAll(session);
		},
	},
	{
		name: 'git: stage one file and commit only it',
		weight: 5,
		run: async session => {
			const { project, user } = session,
				message = `Jeden plik ${project.number()}`;
			await ensureClean(session);
			const files = [`src/a-${project.number()}.txt`, `src/b-${project.number()}.txt`];
			files.forEach(file => project.write(file, `${project.line()}\n`));
			await user.press(OPEN_GIT, group('Changes', 2));
			await selectChange(session, files[0]!);
			await user.press('+', group('Staged Changes', 1));
			await describe(session, message);
			await user.press(KEY.tab, '[✓ Commit]');
			await user.press(KEY.enter, shows(`Committed: ${message}`));
			checkEqual(project.git('show', '--name-only', '--format=', 'HEAD'), files[0], 'files in the commit');
			checkEqual(project.status, [`?? ${files[1]}`], 'the other file is not committed');
		},
	},
	{
		name: 'git: amend the last commit',
		weight: 3,
		run: async session => {
			const { project, user } = session;
			await commitAll(session);
			const count = project.git('rev-list', '--count', 'HEAD');
			ensureChange(session);
			await user.press(OPEN_GIT, CHANGES);
			await session.run('Git: Commit (Amend)', 'There are no staged changes to commit.');
			await user.press(KEY.enter, 'Amended the');
			checkEqual(project.git('rev-list', '--count', 'HEAD'), count, 'the number of commits');
			checkEqual(project.status, [], 'nothing is left to commit');
		},
	},
	{
		name: 'git: undo the last commit and make it again',
		weight: 2,
		run: async session => {
			const { project } = session;
			await ensureClean(session);
			const before = head(session),
				message = await commitAll(session);
			await session.run('Git: Undo Last Commit', 'Undone: ');
			checkEqual(head(session), before, 'the commit from before');
			check(project.status.length > 0, 'the changes stay in the files');
			await session.run('Git: Commit', shows(`Committed: ${message}`));
			checkEqual(project.lastMessage, message, 'the message returned to the field');
		},
	},
	{
		name: 'git: discard changes',
		weight: 4,
		run: async session => {
			const { project, random, user } = session;
			await ensureClean(session);
			const file = random.pick(project.editable),
				before = project.read(file);
			project.write(file, 'do odrzucenia\n');
			await user.press(OPEN_GIT, group('Changes', 1));
			await session.run('Git: Discard All Changes', 'Are you sure you want to discard changes');
			await user.send(KEY.enter);
			// Git removes the file for a moment before it writes the previous content.
			await session.untilContent(file, before);
			await session.eventually(() => !project.status.length, 'no changes');
		},
	},
	{
		name: 'git: compare a change and correct it in the comparison',
		weight: 5,
		run: async session => {
			const { project, random, user } = session;
			await ensureClean(session);
			const file = random.pick(project.editable),
				before = project.read(file);
			project.write(file, `porównanie\n${before}`);
			await user.press(OPEN_GIT, group('Changes', 1));
			await selectChange(session, file);
			await user.press([KEY.enter, KEY.f7], /Change \d+ of \d+/);
			await user.press([KEY.ctrlHome, 'poprawione '], 'poprawione porównanie');
			await user.press(KEY.ctrl('s'), () => project.read(file) === session.saved(`poprawione porównanie\n${before}`), 'saved correction');
		},
	},
	{
		name: 'git: create a branch',
		weight: 4,
		run: async session => {
			const { project, user } = session,
				name = `praca-${project.number()}`;
			await session.run('Git: Checkout to...', 'Create new branch...');
			await user.press(name, /│ \+ Create new branch\.\.\. /);
			await user.press(KEY.enter, isOnBranch(session, name), `branch ${name}`);
			checkEqual(project.branch, name, 'the current branch');
		},
	},
	{
		name: 'git: switch to another branch',
		weight: 5,
		run: async session => {
			const { project, random } = session,
				others = localBranches(session).filter(name => name !== project.branch);
			await goTo(session, others.length ? random.pick(others) : MAIN);
		},
	},
	{
		name: 'git: delete a branch',
		weight: 2,
		run: async session => {
			const { project, random, user } = session,
				others = localBranches(session).filter(name => name !== project.branch && name !== MAIN);
			if (!others.length) {
				return;
			}
			const name = random.pick(others);
			await session.run('Git: Delete Branch...', 'Select a branch to delete');
			await user.press([name, KEY.enter], () => user.has('is not fully merged') || user.has('Deleted branch'), 'answer');
			if (user.has('is not fully merged')) {
				await user.press(KEY.enter, 'Deleted branch');
			}
			check(!localBranches(session).includes(name), `the branch ${name} is gone`);
		},
	},
	{
		name: 'git: publish a branch',
		weight: 1,
		run: async session => {
			const { project, user } = session,
				name = `publiczna-${project.number()}`;
			await ensureClean(session);
			await session.run('Git: Checkout to...', 'Create new branch...');
			await user.press([name, KEY.enter], isOnBranch(session, name), `branch ${name}`);
			await session.run('Git: Publish Branch...', 'Published to');
			checkEqual(project.git('ls-remote', '--heads', 'origin', name).split(/\s/)[0], head(session), 'the branch on the server');
			await goTo(session, MAIN);
		},
	},
	{
		name: "git: pull a colleague's commit",
		weight: 5,
		run: async session => {
			const { project } = session,
				file = `docs/kolega-${project.number()}.txt`;
			await goTo(session, MAIN);
			await ensureClean(session);
			project.pushAsColleague(file, 'od kolegi\n');
			await pull(session, 'Pulled from');
			checkEqual(project.read(file), 'od kolegi\n', "the colleague's file");
		},
	},
	{
		name: 'git: push',
		weight: 5,
		run: async session => {
			const { project } = session;
			await goTo(session, MAIN);
			await commitAll(session);
			await session.run('Git: Push', 'Pushed to');
			checkEqual(project.git('ls-remote', '--heads', 'origin', MAIN).split(/\s/)[0], head(session), 'the commit on the server');
		},
	},
	{
		name: 'git: push refused because the server has newer commits, then sync',
		weight: 2,
		expects: /git\.push failed|Try running/,
		run: async session => {
			const { project, user } = session;
			await goTo(session, MAIN);
			await commitAll(session);
			project.pushAsColleague(`docs/kolega-${project.number()}.txt`, 'od kolegi\n');
			await session.run('Git: Push', 'Try running "Pull" first');
			await user.press('\x1b[27u', () => !user.has('Try running "Pull" first'));
			await syncWithServer(session);
		},
	},
	{
		name: 'git: resolve a merge conflict',
		weight: 2,
		expects: /merge conflicts|git\.pull failed/,
		run: async session => {
			const { project, user } = session;
			await pullConflict(session);
			await session.open(SHARED);
			await user.until('<<<<<<<', 'conflict markers');
			await user.send(KEY.ctrl('a'), KEY.paste('wersja wspólna\n'));
			await session.save(SHARED, 'wersja wspólna\n');
			await user.press(OPEN_GIT, group('Merge Changes', 1));
			await selectChange(session, SHARED);
			await user.press('+', group('Staged Changes', 1));
			await describe(session, 'Scalenie');
			await session.run('Git: Commit', shows('Committed: Scalenie'));
			checkEqual(project.git('log', '-1', '--format=%P').split(' ').length, 2, 'parents of the merge commit');
			await syncWithServer(session);
		},
	},
	{
		name: 'git: abort a merge with a conflict',
		weight: 1,
		expects: /merge conflicts|git\.pull failed/,
		run: async session => {
			const { project, user } = session,
				mine = await pullConflict(session);
			await session.run('Git: Abort Merge', () => !user.app.status.includes('Merging'), 'aborted merge');
			checkEqual(project.read(SHARED), mine, 'my version');
			// Otherwise every later pull would hit the same conflict.
			project.git('reset', '-q', '--hard', `origin/${MAIN}`);
		},
	},
	{
		name: 'git: stash changes when switching a branch and restore them',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				other = `schowek-${project.number()}`,
				file = `docs/${other}.txt`,
				mine = `moja zmiana ${project.number()}\n`;
			await ensureClean(session);
			const start = project.branch;
			project.write(file, 'początek\n');
			await commitAll(session);
			// Another terminal: the program must notice the branch by itself.
			project.git('checkout', '-q', '-b', other);
			project.write(file, 'na innej gałęzi\n');
			project.git('commit', '-qam', 'Na innej gałęzi');
			project.git('checkout', '-q', start);
			project.write(file, mine);
			await session.run('Git: Checkout to...', 'Create new branch...');
			await user.press([other, KEY.enter], 'would be overwritten by checkout');
			await user.press(KEY.enter, 'Your changes were stashed');
			checkEqual(project.branch, other, 'the current branch');
			await user.send('\x1b[27u');
			await goTo(session, start);
			await session.run('Git: Pop Latest Stash', 'Restored the');
			checkEqual(project.read(file), mine, 'the restored change');
		},
	},
	{
		name: 'git: browse the history',
		weight: 5,
		run: async session => {
			const { user } = session,
				showsCommitChange = (): boolean => /\([0-9a-f]{7}\)/.test(user.activeTab ?? '');
			await ensureClean(session);
			// A change left open by this action would pass for the one opened below, and a menu that opened later would take the next keys.
			while (showsCommitChange()) {
				const shown = user.activeTab;
				await user.press(KEY.ctrl('w'), () => user.activeTab !== shown, 'closed change');
			}
			// The header is not visible when the list is scrolled.
			await user.press(OPEN_HISTORY, /[◉●]|› GRAPH/, 'history');
			if (user.has('› GRAPH')) {
				await user.press(KEY.right, '⌄ GRAPH', 'expanded history');
			}
			await user.until(/[◉●]/, 'commits in the history');
			// The first line is the header, and below it is the last commit.
			await user.press([KEY.home, KEY.down, KEY.enter], () => true);
			// On a file `Space` shows what the commit changed in it, and on a commit it opens a menu, in which other keys would do something.
			const hasMenu = (): boolean => user.has('│ Copy Commit ID');
			await user.press([KEY.down, ' '], () => hasMenu() || showsCommitChange(), 'a change or the menu of a commit');
			if (hasMenu()) {
				await user.press('\x1b[27u', () => !hasMenu(), 'closed menu');
			}
			await user.press([KEY.end, KEY.home], /[◉●]/);
			await user.press(KEY.f6, () => true);
		},
	},
	{
		name: 'git: open the history of a file',
		weight: 2,
		run: async session => {
			const { project, random, user } = session;
			await ensureClean(session);
			await session.open(random.pick(project.editable));
			await session.run('Explorer: Focus on Timeline View', 'TIMELINE');
			await user.press([KEY.down, KEY.up, KEY.enter], () => true);
		},
	},
	{
		name: 'git: revert a commit',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				file = `src/cofany-${project.number()}.txt`;
			await ensureClean(session);
			project.write(file, 'do cofnięcia\n');
			const message = await commitAll(session);
			await session.calmDown();
			await session.run('Git: Revert Commit...', 'Please provide the commit hash');
			await user.press([project.git('rev-parse', '--short', 'HEAD'), KEY.enter], 'Reverted');
			checkEqual(project.lastMessage, `Revert "${message}"`, 'the message of the last commit');
			check(!project.exists(file), 'the file is gone');
		},
	},
	{
		name: 'git: cherry-pick a commit from another branch',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				branch = `wisienka-${project.number()}`,
				file = `src/${branch}.txt`;
			await ensureClean(session);
			const start = project.branch;
			project.git('checkout', '-q', '-b', branch);
			project.write(file, 'przeniesiony\n');
			project.git('add', '-A');
			project.git('commit', '-qm', `Praca ${branch}`);
			const commit = project.git('rev-parse', '--short', 'HEAD');
			project.git('checkout', '-q', start);
			await session.run('Git: Cherry Pick...', 'Please provide the commit hash');
			await user.press([commit, KEY.enter], 'Cherry-picked');
			checkEqual(project.lastMessage, `Praca ${branch}`, 'the message of the last commit');
			checkEqual(project.read(file), 'przeniesiony\n', 'the file from the other branch');
		},
	},
	{
		name: 'git: create a tag',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				name = `v0.${project.number()}`;
			await session.run('Git: Create Tag...', 'Please provide a tag name');
			await user.press([name, KEY.enter], 'message to annotate');
			await user.press(['Wydanie próbne', KEY.enter], 'Created tag');
			checkEqual(project.git('tag', '--points-at', 'HEAD').split('\n').includes(name), true, 'the tag on the current commit');
		},
	},
]);
