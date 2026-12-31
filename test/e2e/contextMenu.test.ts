/** The right-click menus: what they contain, depending on the place, and whether a command concerns what was clicked. */
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import { describe, it } from 'node:test';
import { copied, KEY, MOUSE, withApp, type App } from './harness.js';

const files = { 'a.txt': 'raz dwa\n', 'b.txt': 'raz\n', 'kat/c.txt': 'raz\n' };
const PROMPT = /│\$ +$/;
const text = (app: App): string => app.screen.join('\n');
const has = (app: App, value: string) => (): boolean => text(app).includes(value);
const hasNot = (app: App, value: string) => (): boolean => !text(app).includes(value);
const tab = (app: App, name: string): { x: number; y: number } => ({ x: app.tabs.indexOf(name), y: 1 });
/** The names of the tabs in order. */
const tabs = (app: App): string => [...app.tabs.matchAll(/([^\s▎]+) [×●]/g)].map(match => match[1]).join(' ');
/** The items of the open menu without shortcuts. */
const items = (app: App): string[] =>
	app.screen.flatMap(line => /│ ((?:[A-Z][\w.]*|to the|in|Explorer View)(?: [\w.]+)*) {3,}[^│]*│/.exec(line)?.[1] ?? []);

/** Opens a menu and chooses an item from it. Waits until the menu disappears, because it covers the content. */
async function choose(app: App, at: { x: number; y: number }, item: string): Promise<void> {
	await app.press(MOUSE.rightClick(at), `│ ${item} `);
	await app.press(MOUSE.click(app.find(`│ ${item} `, 2)), hasNot(app, `│ ${item} `));
}

/** Opens files on tabs in the given order. The last one is active. */
async function openTabs(app: App, ...names: readonly string[]): Promise<void> {
	await app.until('kat');
	for (const [i, name] of names.entries()) {
		await app.press(KEY.ctrl('p') + name, '┌─');
		await app.press(KEY.enter, () => tabs(app).split(' ').length === i + 1 && hasNot(app, '┌─')());
	}
	assert.equal(tabs(app), names.join(' '));
}

describe('right-click menu', { concurrency: 4 }, () => {
	it('of a tab concerns the clicked one, even though it is in the background', () =>
		withApp(files, async (app, { file }) => {
			await openTabs(app, 'a.txt', 'b.txt', 'c.txt');
			await app.press(MOUSE.rightClick(tab(app, 'a.txt')), 'Close Others');
			assert.deepEqual(items(app), [
				'Close',
				'Close Others',
				'Close to the Right',
				'Close Saved',
				'Close All',
				'Copy Path',
				'Copy Relative Path',
				'Reveal in Explorer View',
			]);
			await app.press(KEY.escape, hasNot(app, 'Close Others'));
			assert.match(app.screen[2]!, /c\.txt/, 'the active tab did not change');
			await choose(app, tab(app, 'a.txt'), 'Copy Path');
			await app.until(() => copied(app).at(-1) === file('a.txt'));
			await choose(app, tab(app, 'c.txt'), 'Copy Relative Path');
			await app.until(() => copied(app).at(-1) === 'kat/c.txt');
			await choose(app, tab(app, 'a.txt'), 'Close');
			await app.until(() => tabs(app) === 'b.txt c.txt');
			assert.match(app.screen[2]!, /c\.txt/);
			await choose(app, tab(app, 'b.txt'), 'Reveal in Explorer View');
			await app.press(KEY.f2 + 'nowa' + KEY.enter, () => tabs(app) === 'nowa.txt c.txt', 'focus on a file in the Explorer');
		}));

	it('of a tab closes several at once and asks about unsaved ones', () =>
		withApp({ ...files, 'd.txt': 'raz\n' }, async app => {
			await openTabs(app, 'a.txt', 'b.txt', 'c.txt', 'd.txt');
			await app.press(MOUSE.click(tab(app, 'b.txt')) + 'X', /b\.txt ●/);
			await choose(app, tab(app, 'c.txt'), 'Close to the Right');
			await app.until(() => tabs(app) === 'a.txt b.txt c.txt');
			await app.press(MOUSE.rightClick(tab(app, 'c.txt')), 'Close to the Right');
			app.send(MOUSE.click(app.find('Close to the Right')));
			await app.press(KEY.escape, hasNot(app, 'Close to the Right'), 'on the last tab this item does nothing');
			assert.equal(tabs(app), 'a.txt b.txt c.txt');
			await choose(app, tab(app, 'c.txt'), 'Close Others');
			await app.until('changes you made to b.txt');
			await app.press(KEY.escape, hasNot(app, 'changes you made'));
			assert.equal(tabs(app), 'a.txt b.txt c.txt', 'canceling leaves all tabs');
			await choose(app, tab(app, 'a.txt'), 'Close Saved');
			await app.until(() => tabs(app) === 'b.txt');
			await choose(app, tab(app, 'b.txt'), 'Close All');
			await app.press(KEY.right + KEY.enter, 'Show All Commands');
		}));

	it('of a tab saves a file in the background', () =>
		withApp(files, async (app, { file }) => {
			await openTabs(app, 'a.txt', 'b.txt');
			await app.press(MOUSE.click(tab(app, 'a.txt')) + 'X', /a\.txt ●/);
			await app.press(MOUSE.click(tab(app, 'b.txt')), /▎b\.txt/);
			await app.press(MOUSE.rightClick(tab(app, 'a.txt')), 'Save As...');
			await app.press(MOUSE.click(app.find('│ Save  ', 2)), /a\.txt ×/);
			assert.equal(fs.readFileSync(file('a.txt'), 'utf8'), 'Xraz dwa\n');
			assert.match(app.tabs, /▎b\.txt/);
		}));

	it('of the Explorer copies the path and opens a terminal in the folder', () =>
		withApp(files, async (app, { file }) => {
			await app.until('kat');
			await choose(app, app.find('kat'), 'Copy Path');
			await app.until(() => copied(app).at(-1) === file('kat'));
			await app.press(MOUSE.rightClick({ x: 10, y: 20 }), 'Copy Relative Path');
			app.send(MOUSE.click(app.find('Copy Relative Path')));
			await app.press(KEY.escape, hasNot(app, 'Copy Relative Path'), 'the root folder has no relative path');
			assert.deepEqual(copied(app), [file('kat')]);
			await choose(app, app.find('kat'), 'Open in Integrated Terminal');
			await app.until(PROMPT);
			await app.press('echo "<${PWD##*/}>"' + KEY.enter, '<kat>');
		}));

	it('a name with control characters goes to the clipboard, not to the terminal', () => {
		const name = 'zly\x1b]52;c;WA==\x07\nplik';
		return withApp({ [name]: 'raz\n' }, async (app, { file }) => {
			await app.until('zly␛');
			await app.press(MOUSE.click(app.find('zly␛')), /zly␛.* ×/);
			await choose(app, tab(app, 'zly␛'), 'Copy Path');
			await app.until(() => copied(app).length > 0);
			assert.deepEqual(copied(app), [file(name)]);
		});
	});

	it('of search results copies, replaces and removes from the list', () =>
		withApp(files, async (app, { file }) => {
			await app.until('kat');
			await app.press(MOUSE.click({ x: 1, y: 3 }), 'SEARCH');
			await app.press('raz', '3 results in 3 files');
			const row = (name: string, dy = 0): { x: number; y: number } => ({ x: 8, y: app.find(name).y + dy });
			await app.press(MOUSE.rightClick(row('⌄ a.txt')), 'Copy All');
			assert.deepEqual(items(app), ['Dismiss', 'Copy', 'Copy Path', 'Copy All', 'Reveal in Explorer View']);
			await app.press(MOUSE.click(app.find('Copy All')), () => copied(app).length === 1);
			assert.equal(
				copied(app)[0],
				['a.txt', 'b.txt', 'kat/c.txt'].map(name => `${file(name)}\n  1,1: ${name === 'a.txt' ? 'raz dwa' : 'raz'}`).join('\n\n'),
			);
			await app.until(hasNot(app, 'Copy All'));
			await app.press(MOUSE.rightClick(row('⌄ a.txt', 1)), 'Copy All');
			assert.deepEqual(items(app), ['Dismiss', 'Copy', 'Copy All'], 'a match has no path');
			await app.press(MOUSE.click(app.find('│ Copy  ', 2)), () => copied(app).at(-1) === '1,1: raz dwa');
			await app.until(hasNot(app, 'Copy All'));
			await choose(app, row('⌄ b.txt'), 'Dismiss');
			await app.until('2 results in 2 files');
			await app.press(MOUSE.click(app.find('›raz')), 'Replace');
			await app.press(MOUSE.click(app.find('Replace', 2)) + 'trzy', 'trzy');
			await choose(app, row('⌄ a.txt', 1), 'Replace');
			await app.until('1 result in 1 file');
			assert.equal(fs.readFileSync(file('a.txt'), 'utf8'), 'trzy dwa\n');
			await choose(app, row('⌄ c.txt'), 'Reveal in Explorer View');
			await app.until(() => has(app, 'EXPLORER')() && has(app, 'c.txt')());
		}));

	it('of a text field works on its content, also in a selection list', () =>
		withApp(files, async app => {
			await app.until('kat');
			await app.press(MOUSE.click({ x: 1, y: 3 }), 'SEARCH');
			await app.press('nic', 'No results');
			await app.press(MOUSE.rightClick(app.find('nic')), 'Select All');
			assert.deepEqual(items(app), ['Undo', 'Redo', 'Cut', 'Copy', 'Paste', 'Select All']);
			await app.press(MOUSE.click(app.find('Select All')), hasNot(app, 'Select All'));
			await choose(app, app.find('nic'), 'Cut');
			await app.until(hasNot(app, 'nic'));
			assert.deepEqual(copied(app), ['nic']);
			await app.press(KEY.ctrl('p'), 'Search files by name');
			await choose(app, app.find('Search files by name'), 'Paste');
			await app.until(/│ nic /, 'pastes into the list, which stays open');
			await app.press(MOUSE.rightClick(app.find('nic')), 'Undo');
			await app.press(KEY.escape, hasNot(app, 'Undo'), 'Escape closes only the menu');
			assert.match(text(app), /│ nic /);
			await app.press(KEY.escape, hasNot(app, '│ nic '));
		}));

	it('of the terminal is different on a tab and next to it', () =>
		withApp(files, async app => {
			await app.until('kat');
			await app.press(KEY.ctrlJ, PROMPT);
			const header = { x: 95, y: app.find('TERMINAL').y };
			await choose(app, header, 'New Terminal');
			await app.until(/▎ 2: /);
			await choose(app, app.find(' 1: ', 1), 'Kill Terminal');
			await app.until(() => !/ 2: /.test(app.screen[header.y]!));
			await choose(app, app.find(' 1: ', 1), 'Kill Terminal');
			await app.until(hasNot(app, 'TERMINAL'));
		}));

	it('works without open files, and the right button outside opens the next one', () =>
		withApp(files, async app => {
			await app.until('kat');
			await app.press(MOUSE.rightClick({ x: 60, y: 15 }), 'New Text File');
			await app.press(MOUSE.rightClick(app.find('a.txt')), () => has(app, 'Rename...')() && hasNot(app, 'New Text File')());
			await app.press(MOUSE.rightClick({ x: 60, y: 25 }), () => has(app, 'New Text File')() && hasNot(app, 'Rename...')());
			await app.press(MOUSE.click({ x: 10, y: 25 }), hasNot(app, 'New Text File'), 'the left one only closes');
			await choose(app, { x: 60, y: 15 }, 'New Text File');
			await app.until(/Untitled-1 ×/);
			await choose(app, { x: 90, y: 1 }, 'Open File...');
			await app.until('Search files by name');
		}));

	it('shortcuts do the same', () =>
		withApp(files, async (app, { file }) => {
			await openTabs(app, 'a.txt', 'b.txt', 'c.txt');
			await app.press('\x0bp', () => copied(app).at(-1) === file('kat/c.txt'), 'Ctrl+K P');
			await app.press('X' + '\x0bu', () => tabs(app) === 'c.txt', 'Ctrl+K U leaves the unsaved one');
			await app.press('\x0bw', 'changes you made to c.txt', 'Ctrl+K W');
			await app.press(KEY.right + KEY.enter, 'Show All Commands');
			await app.press(MOUSE.click(app.find('kat')), 'c.txt');
			await app.press('\x1b\x03', () => copied(app).at(-1) === file('kat'), 'Ctrl+Alt+C in the Explorer');
		}));
});
