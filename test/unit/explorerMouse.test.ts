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

describe('przeciąganie w eksploratorze', () => {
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
		['plik do katalogu', rootFile, src, 'src'],
		['plik na inny plik trafia do jego katalogu', rootFile, deepFile, 'lib'],
		['plik do głównego katalogu', deepFile, root, 'p'],
		['plik na plik z głównego katalogu', deepFile, rootFile, 'p'],
		['katalog do innego katalogu', src, docs, 'docs'],
		['plik zostaje w swoim katalogu', srcFile, src, undefined],
		['plik obok pliku z tego samego katalogu', srcFile, lib, 'lib'],
		['katalog na siebie', src, src, undefined],
		['katalog do własnego wnętrza', src, lib, undefined],
		['katalog na plik w swoim wnętrzu', src, deepFile, undefined],
		['głównego katalogu nie można przenieść', root, docs, undefined],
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

	it('poza drzewem i prawym przyciskiem niczego nie przenosi', () => {
		const dragged = mouse(rootFile);
		dragged.drag(event(), mouse(src));
		dragged.drag(event(), {});
		assert.equal(dragged.dropFolder, undefined, 'wskaźnik wyszedł z drzewa');
		dragged.drag(event('right'), mouse(src));
		dragged.release();
		assert.deepEqual(log, []);
	});

	it('powrót na początek nie otwiera pliku, a drgnięcie w miejscu nadal klika', () => {
		const moved = mouse(rootFile);
		moved.drag(event(), mouse(src));
		moved.drag(event(), mouse(rootFile));
		moved.release();
		moved.click(event());
		assert.deepEqual(log, []);
		const still = mouse(rootFile);
		canScroll = true;
		assert.equal(still.drag(event(), mouse(rootFile)), false, 'nie przewija, zanim wskaźnik opuści pozycję');
		still.release();
		still.click(event());
		assert.deepEqual(log, ['click']);
	});

	it('rozwija katalog po chwili i tylko raz', () => {
		docs.isExpanded = src.isExpanded = false;
		const dragged = mouse(rootFile);
		assert.equal(dragged.drag(event(), mouse(src)), true, 'czeka');
		mock.timers.tick(400);
		assert.equal(dragged.drag(event(), mouse(docs)), true, 'inny katalog liczy od nowa');
		mock.timers.tick(499);
		assert.equal(dragged.drag(event(), mouse(docs)), true);
		mock.timers.tick(1);
		assert.equal(dragged.drag(event(), mouse(docs)), false);
		docs.isExpanded = false;
		mock.timers.tick(1000);
		assert.equal(dragged.drag(event(), mouse(docs)), false, 'po nieudanym wczytaniu nie próbuje w kółko');
		assert.deepEqual(log, ['expand docs']);
	});

	it('na krawędzi listy powtarza przewijanie', () => {
		canScroll = true;
		assert.equal(mouse(rootFile).drag(event(), mouse(src)), true);
	});
});

describe('przeciąganie kart', () => {
	let moved: number[];
	const tab = (index: number): TabMouse => new TabMouse(index, {}, target => moved.push(target));
	const drop = (from: number, over: MouseTarget | undefined, button?: MouseEvent['button']): number[] => {
		moved = [];
		const dragged = tab(from);
		dragged.drag(event(button), over);
		dragged.release();
		return moved;
	};

	it('karta zajmuje miejsce tej, na którą ją upuszczono', () => {
		assert.deepEqual(drop(0, tab(2)), [2]);
		assert.deepEqual(drop(2, tab(0)), [0]);
		assert.deepEqual(drop(0, new TabPlace(1, {})), [1], '× i puste miejsce też działają');
	});
	it('na sobie, poza paskiem i innym przyciskiem zostaje', () => {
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
	it('pokazuje, gdzie stanie karta', () => {
		assert.equal(strip(undefined), '▎a ×  b ×           ');
		assert.equal(strip(0), '┃a ×  b ×           ');
		assert.equal(strip(1), '▎a × ┃b ×           ');
		assert.equal(strip(2), '▎a ×  b × ┃         ');
		assert.equal(strip(2, 10), '▎a ×  b × ', 'bez miejsca za ostatnią');
	});
});
