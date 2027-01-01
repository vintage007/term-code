import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import type { TestRepository } from '../gitRepository.js';
import { commit, has, hasNot, OPEN_GIT, run, shows, stopsDrawing, text, withRepository } from './gitHarness.js';
import { copied, KEY, MOUSE, type App } from './harness.js';

const OPEN_HISTORY = KEY.ctrl('k') + 'h';
/** The lines of the history without indentation and spacing, from the header down. */
const history = (app: App): string[] => {
	const lines = app.screen.slice(1, -1).map(line => line.slice(4).replace(/ *│(?=[^│]*$| .*).*$/, '')),
		first = lines.findIndex(line => /^ [⌄›] GRAPH/.test(line));
	return first < 0
		? []
		: lines
				.slice(first)
				.map(line => line.trim().replace(/\s+/g, ' '))
				.filter(Boolean);
};
const subjects = (repository: TestRepository, revision = 'HEAD'): string[] =>
	repository.git('log', '--format=%s', revision).trim().split('\n');
/** Waits until the history is loaded. */
const openHistory = (app: App): Promise<void> => app.press(OPEN_HISTORY, /●\S* Początek/);

/** The branch `inna` with one commit and two newer commits on `main`. */
const branches = (repository: TestRepository): void => {
	repository.git('checkout', '-q', '-b', 'inna');
	commit(repository, 'n.txt', 'n\n', 'Z innej gałęzi');
	repository.git('checkout', '-q', 'main');
	commit(repository, 'a.txt', 'raz\nDWA\ntrzy\n', 'Druga zmiana');
	commit(repository, 'b.txt', 'trzeci\n', 'Trzecia zmiana');
};

describe('commit history in the program', { concurrency: 4 }, () => {
	it('is below the list of changes, and the arrows move between them', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, /● Początek/);
				await app.until(shows(app, ['⌄ Changes 1', 'a.txt M']), 'list of changes');
				assert.match(text(app), /⌄ GRAPH +Auto/);
				assert.match(text(app), /◉ Trzecia zmiana/);
				// Below the last change is the history header, and below it the commits.
				await app.press(KEY.down.repeat(2) + KEY.enter, '⎇ main │');
				await app.press(KEY.enter, hasNot(app, 'Tester •'));
				await app.press(KEY.up.repeat(2) + '+', 'Staged Changes', 'back to the list of changes');
				// Tab skips the history: from it and from the list of changes it leads straight to the message.
				await app.press(KEY.tab + 'Opis' + OPEN_HISTORY + KEY.tab + ' dalej', /^.{5}Opis dalej/);
				await app.press(
					OPEN_HISTORY + KEY.shiftTab + '-',
					shows(app, ['⌄ Changes 1', 'a.txt M']),
					'from the history to the list of changes',
				);
			},
			{
				change: repository => {
					branches(repository);
					repository.write('a.txt', 'niezatwierdzone\n');
				},
			},
		));

	it('Ctrl+K H expands a collapsed history', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(KEY.home + KEY.left, '› GRAPH', 'collapsed');
				await app.press(KEY.showExplorer, 'EXPLORER');
				await openHistory(app);
				await app.press(KEY.down + KEY.enter, 'Tester •', 'the keys already concern the history');
			},
			{ change: branches },
		));

	it('expands a commit and shows what it changed in a file', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(KEY.down + KEY.enter, /a\.txt +M/);
				await app.press(KEY.down + ' ', /2- dwa +│ +2\+ DWA/);
				await app.until(/a\.txt \([0-9a-f]{7}\) ×/);
				// The space bar leaves the focus on the list, so the left arrow goes back to the commit, and a second one collapses it.
				await app.press(KEY.left + KEY.left, hasNot(app, / {3}a\.txt +M/));
			},
			{ change: branches },
		));

	it('compares a change from the first commit and a deleted file with an empty side', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(KEY.enter, /b\.txt +D/);
				await app.press(KEY.down + ' ', /1- drugi +│/);
				await app.press(KEY.end + KEY.enter, /a\.txt +A/);
				await app.press(KEY.down + ' ', /│ +1\+ raz/);
			},
			{
				change: repository => {
					fs.rmSync(`${repository.git('rev-parse', '--show-toplevel').trim()}/b.txt`);
					repository.git('commit', '-qam', 'Usunięcie');
				},
			},
		));

	it('cherry-pick copies a commit from another branch chosen on the list', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				assert.doesNotMatch(text(app), /Z innej/);
				await app.press(run('history item') + 'inna', /│ inna/);
				await app.press(KEY.enter, /GRAPH +inna/);
				await app.until('● Z innej gałęzi');
				await app.press(' ', 'Cherry Pick');
				await app.press(KEY.down.repeat(3) + KEY.enter, /Cherry-picked [0-9a-f]{7} Z innej/);
				assert.deepEqual(subjects(repository), ['Z innej gałęzi', 'Trzecia zmiana', 'Druga zmiana', 'Początek']);
				await app.press(run('history item') + KEY.enter, /◉ Z innej gałęzi/, 'Auto range');
			},
			{ change: branches },
		));

	it('reverts the selected commit, and the history shows the new one', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await app.press(KEY.down + ' ', 'Revert Commit');
				await app.press(KEY.down.repeat(4) + KEY.enter, /◉ Revert "Druga/);
				assert.equal(repository.read('a.txt'), 'raz\ndwa\ntrzy\n');
			},
			{ change: branches },
		));

	it('without a selected commit asks for its identifier', () =>
		withRepository(
			async (app, repository) => {
				await app.until(() => app.status.includes('⎇ main'), 'branch');
				await app.press(run('git revert commit'), 'Please provide the commit hash');
				await app.press('main' + KEY.enter, 'This is not a commit hash.');
				assert.equal(subjects(repository).length, 3);
				await app.press(run('git cherry pick'), 'Please provide the commit hash');
				await app.press(repository.git('rev-parse', '--short', 'inna').trim() + KEY.enter, /Cherry-picked [0-9a-f]{7}/);
				assert.equal(subjects(repository)[0], 'Z innej gałęzi');
			},
			{ change: branches },
		));

	it('a conflict while reverting leads to the "Continue" button', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await app.press(KEY.down + ' ', 'Revert Commit');
				await app.press(KEY.down.repeat(4) + KEY.enter, 'There are merge conflicts');
				await app.until(() => app.status.includes('main (Reverting)'), 'reverting in progress');
				await app.press(KEY.f1 + 'git abort', /│ Git: Abort Revert/);
				assert.doesNotMatch(text(app), /Abort (Merge|Rebase|Cherry)/, 'only what is in progress can be aborted');
				await app.press(KEY.escape, hasNot(app, 'Git: Abort'));
				await app.until(shows(app, ['⌄ Merge Changes 1', 'a.txt !']), 'conflict on the list');
				repository.write('a.txt', 'razem\n');
				await app.press(run('git stage all') + OPEN_GIT + KEY.tab, /./);
				repository.git('add', 'a.txt');
				await app.until(shows(app, ['⌄ Staged Changes 1', 'a.txt M']), 'conflict resolved');
				await app.press(run('git commit') + KEY.enter, () => subjects(repository)[0] === 'Revert "Druga zmiana"', 'revert finished');
				await app.until(() => !app.status.includes('Reverting'), 'end of reverting');
			},
			{
				change: repository => {
					commit(repository, 'a.txt', 'druga\n', 'Druga zmiana');
					commit(repository, 'a.txt', 'trzecia\n', 'Trzecia zmiana');
				},
			},
		));

	it('asks about reverting and copying a merge commit', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await app.press(run('git revert commit'), 'This is a merge commit.');
				await app.press(KEY.escape, hasNot(app, 'This is a merge'));
				assert.equal(subjects(repository)[0], 'Scalenie');
				await app.press(run('git revert commit'), 'This is a merge commit.');
				await app.press(KEY.enter, () => subjects(repository)[0] === 'Revert "Scalenie"', 'merge reverted');
			},
			{
				change: repository => {
					branches(repository);
					repository.git('merge', '-q', '--no-ff', '-m', 'Scalenie', 'inna');
				},
			},
		));

	it('undoes the last commit and returns its message to the field', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await app.press(run('git undo last'), /◉ Druga zmiana/);
				await app.until(shows(app, ['⌄ Staged Changes 1', 'b.txt M']), 'the changes stayed');
				assert.match(app.screen[2]!, /Trzecia zmiana/);
				assert.deepEqual(subjects(repository), ['Druga zmiana', 'Początek']);
			},
			{ change: branches },
		));

	it('resets the branch to the selected commit only after an answer', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await app.press(KEY.end + run('git reset to'), /Reset "main" to [0-9a-f]{7} Początek\?/);
				await app.press(KEY.escape, hasNot(app, 'Reset "main"'));
				assert.equal(subjects(repository).length, 3);
				await app.press(run('git reset to'), 'Reset "main"');
				await app.press(KEY.enter, shows(app, ['⌄ Staged Changes 2', 'a.txt M', 'b.txt M']), 'the changes stayed in the files');
				await app.until(/◉ Początek/);
				repository.git('reset', '-q', '--hard', 'ORIG_HEAD');
				await app.until(/◉ Trzecia zmiana/);
				await app.press(OPEN_HISTORY + KEY.end + run('git reset to'), 'Reset "main"');
				await app.press(KEY.right + KEY.enter, /◉ Początek/);
				assert.deepEqual([subjects(repository), repository.status()], [['Początek'], []]);
			},
			{ change: branches },
		));

	it('from the selected commit creates a branch and a tag, copies its data and goes to it', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				const id = repository.git('rev-parse', 'HEAD~').trim();
				await app.press(KEY.down + ' ', 'Create Tag...');
				await app.press(KEY.down.repeat(2) + KEY.enter, 'Please provide a tag name');
				await app.press('v 1' + KEY.enter, 'message to annotate');
				await app.press(KEY.enter, /Druga zm\S* +v-1/);
				assert.equal(repository.git('rev-parse', 'v-1').trim(), id);

				await app.press(' ', 'Create Branch...');
				await app.press(KEY.down + KEY.enter, 'Please provide a new branch');
				await app.press('od-drugiej' + KEY.enter, () => app.status.includes('⎇ od-drugiej'), 'new branch');
				assert.equal(repository.git('rev-parse', 'HEAD').trim(), id);

				await app.press(' ' + KEY.end + KEY.enter, () => copied(app).at(-1) === 'Druga zmiana', 'message in the clipboard');
				await app.press(' ' + KEY.end + KEY.up + KEY.enter, () => copied(app).at(-1) === id, 'identifier in the clipboard');

				await app.press(KEY.end + ' ' + KEY.enter, () => /⎇ [0-9a-f]{8} /.test(app.status), 'commit without a branch');
				assert.equal(repository.git('branch', '--show-current').trim(), '');
			},
			{ change: branches },
		));

	it('shows the files in which two places in the history differ', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(' ', 'Compare with...');
				await app.press(KEY.end + KEY.up.repeat(2) + KEY.enter, 'Select a reference to compare');
				await app.press('inna' + KEY.enter, /⌄ inna ↔ [0-9a-f]{7}/);
				await app.until(() => history(app).slice(2, 5).join() === 'a.txt M,b.txt M,n.txt D', 'differences');
				await app.press(' ', /a\.txt \(inna ↔ [0-9a-f]{7}\) ×/);
				await app.press(KEY.left + KEY.delete, hasNot(app, /⌄ inna ↔/));
				await app.press(run('git create tag') + 'tutaj' + KEY.enter + KEY.enter, /tutaj|\+1/);
				await app.press(OPEN_HISTORY + KEY.home + KEY.down + ' ' + KEY.end + KEY.up.repeat(2) + KEY.enter, 'Select a reference');
				await app.press('tutaj' + KEY.enter, 'There are no changes between "tutaj"');
			},
			{ change: branches },
		));

	it('notices a branch and a commit from the terminal, and without changes draws nothing', () =>
		withRepository(
			async (app, repository) => {
				await openHistory(app);
				await stopsDrawing(app);
				repository.git('tag', 'z-terminala', 'HEAD~2');
				await app.until(/● Początek.* z-term/);
				commit(repository, 'c.txt', 'c\n', 'Z terminala');
				await app.until(/◉ Z terminala/);
				await stopsDrawing(app);
			},
			{ change: branches },
		));

	it('near the end of the list loads older commits', () =>
		withRepository(
			async app => {
				await app.press(OPEN_HISTORY, /◉ commit 119/);
				// The first of the just loaded ones becomes selected.
				await app.press(KEY.end, /● commit 69 /);
				await app.press(KEY.end, /● commit 19 /);
				await app.press(KEY.end, /● Początek/);
			},
			{
				change: repository => {
					for (let i = 0; i < 120; i++) {
						repository.git('commit', '-q', '--allow-empty', '-m', `commit ${i}`);
					}
				},
			},
		));

	it('in a repository without commits says that there is no history yet', () =>
		withRepository(app => app.press(OPEN_HISTORY, 'There are no commits yet.'), {
			change: repository => repository.git('update-ref', '-d', 'HEAD'),
		}));

	it('control characters in a message, author and branch name do not reach the terminal', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(KEY.enter, 'Drugi akapit');
				assert.match(text(app), /zły␛\]0;/);
				assert.ok(!app.output.includes('\x1b]0;tytuł'));
			},
			{
				change: repository =>
					repository.git(
						'commit',
						'-q',
						'--allow-empty',
						'--author',
						'Ktoś\x1b]0;tytuł\x07 <x@example.com>',
						'-m',
						'zły\x1b]0;tytuł\x07\n\nDrugi akapit',
					),
			},
		));

	it('fits in an 80×24 window and reveals the files of an expanded commit', () =>
		withRepository(
			async app => {
				await openHistory(app);
				await app.press(KEY.end + KEY.enter, /c\.txt src +A/);
				assert.match(text(app), /● Początek/);
				await app.press(' ', 'Copy Commit Message');
				assert.ok(app.screen.every(line => line.length <= 80));
			},
			{
				cols: 80,
				rows: 24,
				change: repository => {
					for (let i = 0; i < 12; i++) {
						repository.git('commit', '-q', '--allow-empty', '-m', `commit ${i}`);
					}
				},
			},
		));

	describe('mouse', () => {
		it('a click expands a commit and shows a change, and "…" and the right button open the menu', () =>
			withRepository(
				async app => {
					await openHistory(app);
					await app.press(MOUSE.click(app.find('Druga zmiana')), /a\.txt +M/);
					await app.press(MOUSE.click(app.find('a.txt')), /2- dwa +│ +2\+ DWA/);
					await app.press(MOUSE.rightClick(app.find('Trzecia')), 'Undo Last Commit');
					await app.press(KEY.escape, hasNot(app, 'Undo Last'));
					const row = app.find('◉ Trzecia');
					await app.press(MOUSE.click({ x: app.screen[row.y]!.indexOf('…', 20), y: row.y }), 'Undo Last Commit');
					await app.press(KEY.escape, hasNot(app, 'Undo Last'));
					await app.press(MOUSE.click(app.find('⌄ GRAPH')), '› GRAPH');
				},
				{ change: branches },
			));

		it('a click on the range name allows choosing another history', () =>
			withRepository(
				async app => {
					await openHistory(app);
					await app.press(MOUSE.click(app.find('Auto')), 'Select the branch or tag to view');
					await app.press(MOUSE.click(app.find('All history')), '● Z innej');
					assert.ok(has(app, /GRAPH +All/)());
				},
				{ change: branches },
			));
	});
});

describe('file history', { concurrency: 4 }, () => {
	const rename = (repository: TestRepository): void => {
		commit(repository, 'a.txt', 'raz\nDWA\ntrzy\n', 'Druga zmiana');
		commit(repository, 'b.txt', 'nie dotyczy\n', 'Inny plik');
		repository.git('mv', 'a.txt', 'z.txt');
		repository.git('commit', '-qm', 'Nowa nazwa');
	};
	const openFile = async (app: App, name: string): Promise<void> => {
		await app.press(KEY.ctrl('p') + name, new RegExp(`${name.replace('.', '\\.')} +(file|recently)`));
		await app.press(KEY.enter, new RegExp(`^.*▎${name.replace('.', '\\.')} ×`));
	};

	it('shows the commits of the open file, also from before a rename', () =>
		withRepository(
			async app => {
				await app.until('› TIMELINE');
				await openFile(app, 'z.txt');
				await app.press(run('timeline'), '⌄ TIMELINE z.txt');
				await app.until('● Początek');
				assert.doesNotMatch(text(app), /● Inny plik/);
				await app.press(KEY.down + ' ', /2- dwa +│ +2\+ DWA/);
				await app.until(/a\.txt \([0-9a-f]{7}\) ×/);
				assert.match(text(app), /⌄ TIMELINE z\.txt/, 'the list still concerns the same file');
				await openFile(app, 'b.txt');
				await app.until('● Inny plik');
				assert.doesNotMatch(text(app), /Nowa nazwa/);
			},
			{ change: rename },
		));

	it('opens from the file menu and sees a new commit', () =>
		withRepository(
			async (app, repository) => {
				await app.until('b.txt');
				await app.until('› TIMELINE');
				await app.press(MOUSE.rightClick(app.find('b.txt')), 'Open Timeline');
				await app.press(MOUSE.click(app.find('Open Timeline')), '● Inny plik');
				commit(repository, 'b.txt', 'znowu\n', 'Najnowsza zmiana');
				await app.until('● Najnowsza zmiana');
				await app.press(MOUSE.rightClick(app.find('● Inny plik')), 'Copy Commit ID');
				await app.press(
					MOUSE.click(app.find('Copy Commit ID')),
					() => copied(app).at(-1) === repository.git('rev-parse', 'HEAD~2').trim(),
					'identifier in the clipboard',
				);
			},
			{ change: rename },
		));

	it('an arrow from the end of the tree goes to the history, and then keys do not concern files', () =>
		withRepository(
			async (app, _repository, { file }) => {
				await app.until('› TIMELINE');
				await openFile(app, 'z.txt');
				await app.press(run('reveal active'), /z\.txt/);
				await app.press(KEY.down + KEY.enter, '● Nowa nazwa');
				app.send(KEY.down + KEY.backspace);
				await stopsDrawing(app);
				assert.doesNotMatch(text(app), /Are you sure/);
				await app.press(KEY.up.repeat(2) + KEY.backspace, /Are you sure.*z\.txt/);
				await app.press(KEY.escape, hasNot(app, 'Are you sure'));
				assert.ok(fs.existsSync(file('z.txt')));
			},
			{ change: rename },
		));

	it('without a trusted repository it is not visible, and the command leads to the trust question', () =>
		withRepository(
			async app => {
				await app.until('a.txt');
				await stopsDrawing(app);
				assert.doesNotMatch(text(app), /TIMELINE/);
				await app.press(run('timeline'), 'Do you trust');
			},
			{ isTrusted: false },
		));
});
