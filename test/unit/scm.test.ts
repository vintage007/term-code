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

describe('lista zmian', () => {
	const files = ['b.txt', 'a.txt', 'c.txt'].map(path => change('workingTree', path));
	const labels = (list: ChangeList): string[] => list.items.map(item => (isGroup(item) ? item.label : item.path));
	const focused = (list: ChangeList): string | undefined => {
		const item = list.focused;
		return isGroup(item) ? item.label : item && `${item.group} ${item.path}`;
	};

	it('dzieli na grupy z VS Code, układa według ścieżki i pomija puste', () => {
		const list = new ChangeList();
		list.update([...files, change('merge', 'x.txt', 'bothModified'), change('index', 'b.txt')]);
		assert.deepEqual(labels(list), ['Merge Changes', 'x.txt', 'Staged Changes', 'b.txt', 'Changes', 'a.txt', 'b.txt', 'c.txt']);
		list.update([]);
		assert.deepEqual(labels(list), []);
		assert.equal(list.focused, undefined);
	});

	it('po wybraniu pliku do commita przechodzi do następnego z tej samej grupy', () => {
		const list = new ChangeList();
		list.update(files);
		assert.equal(focused(list), 'workingTree a.txt', 'na początku pierwszy plik, a nie nagłówek');
		list.focus(files[1]);
		list.update([change('index', 'a.txt'), files[0]!, files[2]!]);
		assert.equal(focused(list), 'workingTree b.txt');
		list.focus(files[2]);
		list.update([change('index', 'a.txt'), change('index', 'c.txt'), files[0]!]);
		assert.equal(focused(list), 'workingTree b.txt', 'za ostatnim jest poprzedni');
		list.update([change('index', 'a.txt')]);
		assert.equal(focused(list), 'index a.txt', 'gdy grupa zniknęła, najbliższy wiersz');
	});

	it('zwija grupę i pamięta to po odświeżeniu', () => {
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
		assert.equal(list.move(-1), false, 'wyżej nic nie ma');
	});
});

describe('co z czym porównać', () => {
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

describe('pytanie przed odrzuceniem zmian', () => {
	const tracked = [change('workingTree', 'src/a.txt'), change('workingTree', 'b.txt')],
		untracked = [change('workingTree', 'nowy.txt', 'untracked')],
		deleted = [change('workingTree', 'stary.txt', 'deleted')];
	const cases: [string, GitChange[], GitChange[], RegExp, string[]][] = [
		['jeden plik', tracked.slice(0, 1), [], /discard changes in 'a\.txt'\?/, ['Discard File']],
		['kilka plików', tracked, [], /discard ALL changes in 2 files\?/, ['Discard All 2 Files']],
		['nowy plik znika z dysku', [], untracked, /DELETE the following untracked file: 'nowy\.txt'\?/, ['Delete File']],
		['usunięty plik wraca', deleted, [], /restore 'stary\.txt'\?/, ['Restore File']],
		['mieszane', tracked, untracked, /DELETE .*'nowy\.txt'\? .*ALL changes in 2 files\?/, ['Discard Tracked Files', 'Discard All 3 Files']],
	];
	for (const [name, trackedFiles, untrackedFiles, message, answers] of cases) {
		it(name, () => {
			const question = discardQuestion(trackedFiles, untrackedFiles);
			assert.match(question.message, message);
			assert.deepEqual(question.answers, answers);
			assert.equal(/IRREVERSIBLE/.test(question.detail), name !== 'usunięty plik wraca');
		});
	}
});

describe('otwieranie paska wskazaniem ikony', () => {
	let opened: string[], hover: ActivityHover<string>;
	beforeEach(() => {
		mock.timers.enable({ apis: ['setTimeout'] });
		opened = [];
		hover = new ActivityHover(view => opened.push(view));
	});
	afterEach(() => mock.timers.reset());

	it('otwiera po zatrzymaniu wskaźnika, a nie po samym przejechaniu', () => {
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
		assert.deepEqual(opened, ['scm'], 'ruch w obrębie ikony nie zaczyna od nowa');
	});

	it('nie otwiera, dopóki wskaźnik nie zejdzie z ikony, którą schowano pasek', () => {
		hover.reset();
		hover.move('scm');
		mock.timers.tick(1000);
		assert.deepEqual(opened, []);
		hover.move(undefined);
		hover.move('scm');
		mock.timers.tick(1000);
		assert.deepEqual(opened, ['scm']);
	});

	it('naciśnięcie przycisku rezygnuje z czekania', () => {
		hover.move(undefined);
		hover.move('scm');
		hover.reset();
		mock.timers.tick(1000);
		assert.deepEqual(opened, []);
	});
});
