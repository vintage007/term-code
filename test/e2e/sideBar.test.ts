import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL, editAll, OPEN_GIT, shows, withRepository } from './gitHarness.js';
import { KEY, MOUSE, type App } from './harness.js';

describe('hidden side bar', { concurrency: 4 }, () => {
	const ICON = { x: 1, y: 5 },
		OUTSIDE = { x: 50, y: 15 };
	const isHidden = (app: App) => (): boolean => !/SOURCE CONTROL|EXPLORER/.test(app.tabs);

	it('opens after pointing at an icon and does not take the focus', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press(KEY.enter, /2- dwa/);
				await app.press(KEY.ctrl('b'), isHidden(app), 'bar hidden');
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover(ICON), 'SOURCE CONTROL');
				await app.press('X', /2\+ Xzmiana/, 'typing still goes to the editor');
				// A click on an icon that was only just pointed at goes to the bar instead of hiding it.
				await app.press(MOUSE.click(ICON) + KEY.down, /b\.txt.*↶ \+ M/, 'the arrow already works on the list');
				await app.press(MOUSE.click(ICON), isHidden(app), 'the second click hides it');
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover(ICON), 'SOURCE CONTROL');
				await app.press(MOUSE.click(app.find('⌄ Changes')), '› Changes');
				await app.press(MOUSE.click(ICON), isHidden(app), 'after a click on the bar the icon hides it right away');
			},
			{ change: editAll },
		));

	it('after hiding with a click waits until the pointer leaves the icon', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'list of changes');
				await app.press(MOUSE.click(ICON), isHidden(app), 'bar hidden');
				app.send(MOUSE.hover(ICON), MOUSE.hover({ x: 2, y: 5 }));
				await new Promise(resolve => setTimeout(resolve, 600));
				assert.ok(isHidden(app)());
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover({ x: 1, y: 1 }), 'EXPLORER');
			},
			{ change: editAll },
		));

	it('asks the terminal for mouse movement only when the bar is hidden', () =>
		withRepository(async app => {
			await app.until('EXPLORER');
			assert.ok(!app.output.includes('\x1b[?1003h'));
			await app.press(KEY.ctrl('b'), isHidden(app), 'bar hidden');
			assert.ok(app.output.includes('\x1b[?1003h'));
			await app.press(KEY.ctrl('b'), 'EXPLORER');
			assert.ok(app.output.lastIndexOf('\x1b[?1003l') > app.output.lastIndexOf('\x1b[?1003h'));
			// Ordinary clicking and dragging still work.
			await app.press(MOUSE.click(app.find('b.txt')), 'drugi');
		}));
});
