import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { ChangeList, isGroup } from '../../src/client/scm/changeList.js';
import { comparisonFor } from '../../src/client/scm/gitDiff.js';
import { discardQuestion } from '../../src/client/scm/messages.js';
import { ActivityHover } from '../../src/client/workbench/activityHover.js';
import type { GitChange, GitChangeGroup, GitChangeType } from '../../src/shared/protocol.js';

const change = (group: GitChangeGroup, path: string, type: GitChangeType = 'modified'): GitChange => ({
	group,
	type,
	path,
	originalPath: undefined,
});

describe('list of changes', () => {
	const files = ['b.txt', 'a.txt', 'c.txt'].map(path => change('workingTree', path));
	const labels = (list: ChangeList): string[] => list.items.map(item => (isGroup(item) ? item.label : item.path));
	const focused = (list: ChangeList): string | undefined => {
		const item = list.focused;
		return isGroup(item) ? item.label : item && `${item.group} ${item.path}`;
	};

	it('divides into the groups from VS Code, orders by path and skips empty ones', () => {
		const list = new ChangeList();
		list.update([...files, change('merge', 'x.txt', 'bothModified'), change('index', 'b.txt')]);
		assert.deepEqual(labels(list), ['Merge Changes', 'x.txt', 'Staged Changes', 'b.txt', 'Changes', 'a.txt', 'b.txt', 'c.txt']);
		list.update([]);
		assert.deepEqual(labels(list), []);
		assert.equal(list.focused, undefined);
	});

	it('after a file is staged goes to the next one from the same group', () => {
		const list = new ChangeList();
		list.update(files);
		assert.equal(focused(list), 'workingTree a.txt', 'at the start the first file, not the header');
		list.focus(files[1]);
		list.update([change('index', 'a.txt'), files[0]!, files[2]!]);
		assert.equal(focused(list), 'workingTree b.txt');
		list.focus(files[2]);
		list.update([change('index', 'a.txt'), change('index', 'c.txt'), files[0]!]);
		assert.equal(focused(list), 'workingTree b.txt', 'after the last one comes the previous');
		list.update([change('index', 'a.txt')]);
		assert.equal(focused(list), 'index a.txt', 'when the group disappeared, the nearest line');
	});

	it('collapses a group and remembers it after a refresh', () => {
		const list = new ChangeList();
		list.update(files);
		list.collapseOrFocusParent();
		assert.equal(focused(list), 'Changes');
		list.collapseOrFocusParent();
		assert.deepEqual(labels(list), ['Changes']);
		list.update([...files, change('workingTree', 'd.txt')]);
		assert.deepEqual(labels(list), ['Changes']);
		list.expandOrFocusChild();
		list.expandOrFocusChild();
		assert.equal(focused(list), 'workingTree a.txt');
		assert.equal(list.move(-1), true);
		assert.equal(list.move(-1), false, 'there is nothing above');
	});
});

describe('what to compare with what', () => {
	const cases: [GitChangeGroup, GitChangeType, string | undefined][] = [
		['workingTree', 'modified', 'index workingTree (Working Tree)'],
		['workingTree', 'deleted', 'index none (Deleted)'],
		['workingTree', 'untracked', undefined],
		['index', 'modified', 'head index (Index)'],
		['index', 'added', 'none index (Index)'],
		['index', 'deleted', 'head none (Deleted)'],
		['index', 'renamed', 'head index (Index)'],
		['merge', 'bothModified', undefined],
	];
	for (const [group, type, expected] of cases) {
		it(`${group} ${type}`, () => {
			const result = comparisonFor(change(group, 'a', type));
			assert.equal(result && `${result.original} ${result.modified} (${result.suffix})`, expected);
		});
	}
});

describe('question before discarding changes', () => {
	const tracked = [change('workingTree', 'src/a.txt'), change('workingTree', 'b.txt')],
		untracked = [change('workingTree', 'nowy.txt', 'untracked')],
		deleted = [change('workingTree', 'stary.txt', 'deleted')];
	const cases: [string, GitChange[], GitChange[], RegExp, string[]][] = [
		['one file', tracked.slice(0, 1), [], /discard changes in 'a\.txt'\?/, ['Discard File']],
		['several files', tracked, [], /discard ALL changes in 2 files\?/, ['Discard All 2 Files']],
		['a new file disappears from the disk', [], untracked, /DELETE the following untracked file: 'nowy\.txt'\?/, ['Delete File']],
		['a deleted file comes back', deleted, [], /restore 'stary\.txt'\?/, ['Restore File']],
		['mixed', tracked, untracked, /DELETE .*'nowy\.txt'\? .*ALL changes in 2 files\?/, ['Discard Tracked Files', 'Discard All 3 Files']],
	];
	for (const [name, trackedFiles, untrackedFiles, message, answers] of cases) {
		it(name, () => {
			const question = discardQuestion(trackedFiles, untrackedFiles);
			assert.match(question.message, message);
			assert.deepEqual(question.answers, answers);
			assert.equal(/IRREVERSIBLE/.test(question.detail), name !== 'a deleted file comes back');
		});
	}
});

describe('opening the bar by pointing at an icon', () => {
	let opened: string[], hover: ActivityHover<string>;
	beforeEach(() => {
		mock.timers.enable({ apis: ['setTimeout'] });
		opened = [];
		hover = new ActivityHover(view => opened.push(view));
	});
	afterEach(() => mock.timers.reset());

	it('opens after the pointer stops, not after it just passes', () => {
		hover.move(undefined);
		hover.move('scm');
		mock.timers.tick(200);
		hover.move(undefined);
		mock.timers.tick(1000);
		assert.deepEqual(opened, []);
		hover.move('scm');
		mock.timers.tick(200);
		hover.move('scm');
		mock.timers.tick(100);
		assert.deepEqual(opened, ['scm'], 'movement within an icon does not start over');
	});

	it('does not open until the pointer leaves the icon that hid the bar', () => {
		hover.reset();
		hover.move('scm');
		mock.timers.tick(1000);
		assert.deepEqual(opened, []);
		hover.move(undefined);
		hover.move('scm');
		mock.timers.tick(1000);
		assert.deepEqual(opened, ['scm']);
	});

	it('a button press cancels the waiting', () => {
		hover.move(undefined);
		hover.move('scm');
		hover.reset();
		mock.timers.tick(1000);
		assert.deepEqual(opened, []);
	});
});
