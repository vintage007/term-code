import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ALL, editAll, OPEN_GIT, shows, withRepository } from './gitHarness.js';
import { KEY, MOUSE, type App } from './harness.js';

describe('schowany pasek boczny', { concurrency: 4 }, () => {
	const ICON = { x: 1, y: 5 },
		OUTSIDE = { x: 50, y: 15 };
	const isHidden = (app: App) => (): boolean => !/SOURCE CONTROL|EXPLORER/.test(app.tabs);

	it('otwiera się po najechaniu na ikonę i nie zabiera fokusu', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(KEY.enter, /2- dwa/);
				await app.press(KEY.ctrl('b'), isHidden(app), 'pasek schowany');
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover(ICON), 'SOURCE CONTROL');
				await app.press('X', /2\+ Xzmiana/, 'pisanie nadal trafia do edytora');
				// Kliknięcie w ikonę, na którą dopiero najechano, przechodzi do paska, zamiast go schować.
				await app.press(MOUSE.click(ICON) + KEY.down, /b\.txt.*↶ \+ M/, 'strzałka działa już na liście');
				await app.press(MOUSE.click(ICON), isHidden(app), 'drugie kliknięcie chowa');
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover(ICON), 'SOURCE CONTROL');
				await app.press(MOUSE.click(app.find('⌄ Changes')), '› Changes');
				await app.press(MOUSE.click(ICON), isHidden(app), 'po kliknięciu w pasek ikona chowa go od razu');
			},
			{ change: editAll },
		));

	it('po schowaniu kliknięciem czeka, aż wskaźnik zejdzie z ikony', () =>
		withRepository(
			async app => {
				await app.press(OPEN_GIT, shows(app, ALL), 'lista zmian');
				await app.press(MOUSE.click(ICON), isHidden(app), 'pasek schowany');
				app.send(MOUSE.hover(ICON), MOUSE.hover({ x: 2, y: 5 }));
				await new Promise(resolve => setTimeout(resolve, 600));
				assert.ok(isHidden(app)());
				await app.press(MOUSE.hover(OUTSIDE) + MOUSE.hover({ x: 1, y: 1 }), 'EXPLORER');
			},
			{ change: editAll },
		));

	it('o ruch myszy prosi terminal tylko wtedy, gdy pasek jest schowany', () =>
		withRepository(async app => {
			await app.until('EXPLORER');
			assert.ok(!app.output.includes('\x1b[?1003h'));
			await app.press(KEY.ctrl('b'), isHidden(app), 'pasek schowany');
			assert.ok(app.output.includes('\x1b[?1003h'));
			await app.press(KEY.ctrl('b'), 'EXPLORER');
			assert.ok(app.output.lastIndexOf('\x1b[?1003l') > app.output.lastIndexOf('\x1b[?1003h'));
			// Zwykłe klikanie i przeciąganie działa dalej.
			await app.press(MOUSE.click(app.find('b.txt')), 'drugi');
		}));
});
