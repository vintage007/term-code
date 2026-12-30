import assert from 'node:assert/strict';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { contrast, readableOn } from '../../src/client/terminal/color.js';

// Moduł czyta położenie danych programu przy wczytaniu, a test leży w innym katalogu niż one.
process.env['TERM_CODE_ASSETS'] = path.resolve('out/assets');
const { Theme } = await import('../../src/client/theme.js');

/** Tekst i tło, na którym leży. */
const TEXTS = [
	['editor.foreground', 'editor.background'],
	['sideBar.foreground', 'sideBar.background'],
	['terminal.foreground', 'terminal.background'],
	['statusBar.foreground', 'statusBar.background'],
	['menu.foreground', 'menu.background'],
	['quickInput.foreground', 'quickInput.background'],
] as const;
/** Zaznaczenie i tło, od którego musi się odróżniać. */
const SELECTIONS = [
	['list.focusBackground', 'sideBar.background'],
	['list.inactiveSelectionBackground', 'sideBar.background'],
	['list.dropBackground', 'sideBar.background'],
	['quickInputList.focusBackground', 'quickInput.background'],
	['menu.selectionBackground', 'menu.background'],
	['menubar.selectionBackground', 'titleBar.activeBackground'],
	['tab.activeBackground', 'tab.inactiveBackground'],
] as const;

describe('motywy', () => {
	it('każdy ma czytelny tekst i widoczne zaznaczenie', async () => {
		const theme = await Theme.load();
		assert.equal(theme.entries.length, 10);
		for (const { id, label } of theme.entries) {
			await theme.use(id);
			for (const [text, background] of TEXTS) {
				assert.ok(contrast(theme.color(text, background), theme.color(background)) >= 3, `${label}: ${text}`);
			}
			for (const [selection, background] of SELECTIONS) {
				const isMarked =
					selection === 'tab.activeBackground' && theme.color('tab.activeBorderTop') !== theme.color('tab.inactiveBackground');
				assert.ok(isMarked || theme.color(selection, background) !== theme.color(background), `${label}: ${selection}`);
			}
			assert.equal(theme.color('list.focusBackground') === theme.color('list.inactiveSelectionBackground'), false, label);
		}
	});

	it('nieznany motyw niczego nie zmienia, a z dwóch szybkich zmian wygrywa ostatnia', async () => {
		const theme = await Theme.load(),
			before = theme.color('editor.background');
		await theme.use('Mój');
		assert.equal(theme.color('editor.background'), before);
		await Promise.all([theme.use('Light+'), theme.use('Dark+')]);
		assert.equal(theme.color('editor.background'), '#1e1e1e');
	});

	it('nieczytelny tekst na zaznaczeniu zastępuje bielą albo czernią', () => {
		assert.equal(readableOn('#0060c0', '#616161'), '#ffffff');
		assert.equal(readableOn('#f38518', '#ffffff'), '#000000');
		assert.equal(readableOn('#04395e', '#cccccc'), '#cccccc');
	});
});
