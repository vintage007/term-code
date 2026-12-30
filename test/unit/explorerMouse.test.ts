import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { MouseEvent, MouseTarget } from '../../src/client/terminal/mouse.js';
import type { Theme } from '../../src/client/theme.js';
import { createItem, type ExplorerItem } from '../../src/client/workbench/explorer.js';
import { ExplorerItemMouse } from '../../src/client/workbench/explorerMouse.js';
import { TabMouse, TabPlace } from '../../src/client/workbench/tabMouse.js';
import { tabs } from '../../src/client/workbench/views.js';
import { serverUri } from '../../src/client/connection.js';
import { URI } from '../../src/upstream/editor.js';

const event = (button: MouseEvent['button'] = 'left'): MouseEvent => ({
	type: 'mouse',
	action: 'drag',
	button,
	clicks: 1,
	x: 0,
	y: 0,
	shift: false,
	alt: false,
	ctrl: false,
});

const root: ExplorerItem = {
	uri: serverUri('/p'),
	name: 'p',
	isDirectory: true,
	isSymbolicLink: false,
	depth: -1,
	parent: undefined,
	children: undefined,
	isExpanded: true,
	leadsToException: false,
};
const item = (name: string, parent: ExplorerItem, isDirectory: boolean): ExplorerItem =>
	createItem({ uri: URI.joinPath(parent.uri, name), name, isDirectory, isSymbolicLink: false, parent });
const src = item('src', root, true),
	lib = item('lib', src, true),
	docs = item('docs', root, true),
	deepFile = item('a.ts', lib, false),
	srcFile = item('b.ts', src, false),
	rootFile = item('c.ts', root, false);

describe('dragging in the Explorer', () => {
	let log: string[], canScroll: boolean;
	const mouse = (target: ExplorerItem): ExplorerItemMouse =>
		new ExplorerItemMouse(target, {
			press: () => log.push('press'),
			click: () => log.push('click'),
			expand: folder => {
				log.push(`expand ${folder.name}`);
				folder.isExpanded = true;
			},
			scrollAtEdge: () => canScroll,
			drop: (dragged, folder) => log.push(`${dragged.name} -> ${folder.name}`),
		});
	beforeEach(() => {
		log = [];
		canScroll = false;
		docs.isExpanded = src.isExpanded = lib.isExpanded = true;
		mock.timers.enable({ apis: ['Date'] });
	});
	afterEach(() => mock.timers.reset());

	const cases: [string, ExplorerItem, ExplorerItem, string | undefined][] = [
		['file to a folder', rootFile, src, 'src'],
		['a file onto another file goes to its folder', rootFile, deepFile, 'lib'],
		['file to the root folder', deepFile, root, 'p'],
		['file onto a file from the root folder', deepFile, rootFile, 'p'],
		['folder to another folder', src, docs, 'docs'],
		['a file stays in its folder', srcFile, src, undefined],
		['file next to a file from the same folder', srcFile, lib, 'lib'],
		['folder onto itself', src, src, undefined],
		['folder into itself', src, lib, undefined],
		['folder onto a file inside it', src, deepFile, undefined],
		['the root folder cannot be moved', root, docs, undefined],
	];
	for (const [name, source, over, expected] of cases) {
		it(name, () => {
			const dragged = mouse(source);
			dragged.drag(event(), mouse(over));
			assert.equal(dragged.dropFolder?.name, expected);
			dragged.release();
			assert.deepEqual(log, expected ? [`${source.name} -> ${expected}`] : []);
		});
	}

	it('outside the tree and with the right button moves nothing', () => {
		const dragged = mouse(rootFile);
		dragged.drag(event(), mouse(src));
		dragged.drag(event(), {});
		assert.equal(dragged.dropFolder, undefined, 'the pointer left the tree');
		dragged.drag(event('right'), mouse(src));
		dragged.release();
		assert.deepEqual(log, []);
	});

	it('going back to the start does not open the file, and a twitch in place still clicks', () => {
		const moved = mouse(rootFile);
		moved.drag(event(), mouse(src));
		moved.drag(event(), mouse(rootFile));
		moved.release();
		moved.click(event());
		assert.deepEqual(log, []);
		const still = mouse(rootFile);
		canScroll = true;
		assert.equal(still.drag(event(), mouse(rootFile)), false, 'does not scroll before the pointer leaves the item');
		still.release();
		still.click(event());
		assert.deepEqual(log, ['click']);
	});

	it('expands a folder after a moment and only once', () => {
		docs.isExpanded = src.isExpanded = false;
		const dragged = mouse(rootFile);
		assert.equal(dragged.drag(event(), mouse(src)), true, 'waits');
		mock.timers.tick(400);
		assert.equal(dragged.drag(event(), mouse(docs)), true, 'another folder starts counting anew');
		mock.timers.tick(499);
		assert.equal(dragged.drag(event(), mouse(docs)), true);
		mock.timers.tick(1);
		assert.equal(dragged.drag(event(), mouse(docs)), false);
		docs.isExpanded = false;
		mock.timers.tick(1000);
		assert.equal(dragged.drag(event(), mouse(docs)), false, 'after a failed load does not keep trying');
		assert.deepEqual(log, ['expand docs']);
	});

	it('at the edge of the list repeats the scrolling', () => {
		canScroll = true;
		assert.equal(mouse(rootFile).drag(event(), mouse(src)), true);
	});
});

describe('dragging tabs', () => {
	let moved: number[];
	const tab = (index: number): TabMouse => new TabMouse(index, {}, target => moved.push(target));
	const drop = (from: number, over: MouseTarget | undefined, button?: MouseEvent['button']): number[] => {
		moved = [];
		const dragged = tab(from);
		dragged.drag(event(button), over);
		dragged.release();
		return moved;
	};

	it('a tab takes the place of the one it was dropped on', () => {
		assert.deepEqual(drop(0, tab(2)), [2]);
		assert.deepEqual(drop(2, tab(0)), [0]);
		assert.deepEqual(drop(0, new TabPlace(1, {})), [1], '× and the empty space work too');
	});
	it('on itself, outside the bar and with another button it stays', () => {
		assert.deepEqual(drop(1, tab(1)), []);
		assert.deepEqual(drop(1, {}), []);
		assert.deepEqual(drop(1, undefined), []);
		assert.deepEqual(drop(1, tab(0), 'middle'), []);
	});

	const theme = { color: (id: string) => id } as unknown as Theme;
	const strip = (dropBefore: number | undefined, width = 20): string => {
		const row = tabs(theme, width, {
			items: ['a', 'b'].map((name, i) => ({ name, isActive: i === 0, isDirty: false, target: {}, closeTarget: {} })),
			endTarget: {},
			dropBefore,
		});
		return row.map(span => span.text).join('');
	};
	it('shows where the tab will go', () => {
		assert.equal(strip(undefined), '▎a ×  b ×           ');
		assert.equal(strip(0), '┃a ×  b ×           ');
		assert.equal(strip(1), '▎a × ┃b ×           ');
		assert.equal(strip(2), '▎a ×  b × ┃         ');
		assert.equal(strip(2, 10), '▎a ×  b × ', 'without space after the last one');
	});
});
