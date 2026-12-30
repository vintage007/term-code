import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { SessionSettings } from '../../src/client/editor/settings.js';
import { registerEditMenu } from '../../src/client/menu/editMenu.js';
import { MenuContext, registerFileMenu, registerMenu } from '../../src/client/menu/fileMenu.js';
import { BAR_MENUS, MenuBar } from '../../src/client/menu/menuBar.js';
import { menu, titleBar } from '../../src/client/menu/renderer.js';
import { registerSelectionMenu } from '../../src/client/menu/selectionMenu.js';
import { characterKey, type KeyEvent } from '../../src/client/terminal/input.js';
import type { Row } from '../../src/client/terminal/screen.js';
import type { Theme } from '../../src/client/theme.js';
import { MenuId } from '../../src/upstream/commands.js';
import { ContextKeyService, EditorContextKeys, type IConfigurationService } from '../../src/upstream/editor.js';
import type { IKeybindingService } from '../../src/upstream/keybindings.js';
import type { ICommandService } from '../../src/upstream/quickInput.js';

registerFileMenu();
registerEditMenu();
registerSelectionMenu();
const theme = { color: () => '#000000' } as unknown as Theme;
const press = (key: string): KeyEvent => ({ ...characterKey('a'), key });
const text = (row: Row): string => row.map(span => span.text).join('');

describe('menu z paska', () => {
	let settings: SessionSettings, contextKeys: ContextKeyService, bar: MenuBar, executed: string[];
	const focused = (): string | undefined => bar.focused?.label;

	beforeEach(() => {
		settings = new SessionSettings();
		contextKeys = new ContextKeyService(settings as unknown as IConfigurationService);
		executed = [];
		bar = new MenuBar({
			contextKeys,
			keybindings: {} as IKeybindingService,
			commands: {} as ICommandService,
			keyLabel: () => 'Ctrl+K X',
			run: command => executed.push(command),
		});
	});

	it('pomija niedostępne pozycje i przechodzi przez końce', () => {
		bar.openBarMenu();
		assert.equal(focused(), 'New Text File');
		bar.handleKey(press('down'));
		bar.handleKey(press('down'));
		assert.equal(focused(), 'Open...', 'bez katalogu nie ma New Folder');
		bar.handleKey(press('home'));
		bar.handleKey(press('up'));
		assert.equal(focused(), 'Exit');
		bar.handleKey(press('enter'));
		assert.deepEqual(executed, ['workbench.action.quit']);
		assert.ok(!bar.isOpen);
	});

	it('litera uruchamia pozycję, a wspólna dla dwóch pozycji tylko między nimi przechodzi', () => {
		contextKeys.createKey('workbenchState', 'folder');
		bar.openBarMenu();
		bar.pressMnemonic('f');
		assert.equal(focused(), 'Open Folder...');
		bar.pressMnemonic('F');
		assert.equal(focused(), 'Close Folder');
		assert.deepEqual(executed, []);
		bar.pressMnemonic('e');
		assert.deepEqual(executed, ['explorer.newFolder']);
	});

	it('litera niedostępnej pozycji niczego nie robi', () => {
		bar.openBarMenu();
		bar.pressMnemonic('s');
		bar.pressMnemonic('d');
		assert.deepEqual(executed, []);
		assert.ok(bar.isOpen);
	});

	it('polecenie dostaje miejsce, na którym otwarto menu, a niepotrzebnych pozycji nie widać', () => {
		const calls: unknown[][] = [];
		const tabMenu = new MenuBar({
			contextKeys,
			keybindings: {} as IKeybindingService,
			commands: {} as ICommandService,
			keyLabel: () => '',
			run: (...call) => calls.push(call),
		});
		registerMenu(MenuId.EditorTitleContext, {
			'1_close': [
				['zamknij', 'Close'],
				['zapisz', 'Save', undefined, MenuContext.isEditorDirty],
			],
		});
		const tab = {};
		tabMenu.open(MenuId.EditorTitleContext, { x: 1, y: 1 }, tab);
		assert.deepEqual(
			tabMenu.entries.map(({ label }) => label),
			['Close'],
		);
		tabMenu.handleKey(press('enter'));
		tabMenu.openBarMenu();
		tabMenu.handleKey(press('enter'));
		assert.deepEqual(calls, [
			['zamknij', tab],
			['workbench.action.files.newUntitledFile', undefined],
		]);
		assert.equal(calls[0]![1], tab, 'ta sama karta, a nie jej kopia');
	});

	it('w niskim oknie pokazuje wybraną pozycję', () => {
		bar.openBarMenu();
		bar.handleKey(press('up'));
		const rows = menu(theme, bar, 6);
		assert.equal(rows.length, 6);
		assert.match(text(rows[4]!), /^│ Exit +Ctrl\+K X │$/);
		assert.equal(new Set(rows.map(row => text(row).length)).size, 1, 'ramka ma równe brzegi');
		bar.viewport.scroll(-100);
		assert.match(text(menu(theme, bar, 6)[1]!), /New Text File/, 'kółko przewija bez zmiany wyboru');
		assert.equal(focused(), 'Exit');
	});

	it('pasek zamienia znaki sterujące i mieści się w szerokości', () => {
		const menus = BAR_MENUS.map(({ name }) => ({ name, isOpen: name === 'Edit', target: {} }));
		const row = text(titleBar(theme, 80, 'zly\x1b[2J - projekt', menus));
		assert.match(row, /^ File {2}Edit {2}Selection +zly␛\[2J - projekt +$/);
		assert.equal(row.indexOf('zly'), Math.floor((80 - 'zly␛[2J - projekt'.length) / 2), 'tytuł jest na środku');
		assert.match(text(titleBar(theme, 40, 'zly\x1b[2J - projekt', menus)), /^ File {2}Edit {2}Selection zly␛\[2J - projekt$/);
		assert.equal(text(titleBar(theme, 30, 'x'.repeat(100), menus)).length, 30);
	});

	it('strzałki w bok przechodzą między menu z paska, a menu kontekstowego nie zmieniają', () => {
		bar.openBarMenu();
		bar.handleKey(press('right'));
		assert.equal(focused(), 'Undo');
		assert.deepEqual(bar.origin, { x: ' File '.length, y: 1 }, 'wisi pod swoją nazwą');
		bar.handleKey(press('right'));
		assert.equal(focused(), 'Select All');
		bar.handleKey(press('right'));
		assert.equal(focused(), 'New Text File');
		bar.handleKey(press('left'));
		assert.equal(bar.barMenu?.name, 'Selection');
		bar.open(MenuId.EditorContext, { x: 5, y: 5 });
		const before = bar.entries;
		bar.handleKey(press('right'));
		assert.equal(bar.entries, before);
	});

	it('Edit ma pozycje i kolejność z VS Code', () => {
		bar.openBarMenu(BAR_MENUS[1]);
		assert.deepEqual(
			bar.entries.map(({ label, startsGroup }) => (startsGroup ? `- ${label}` : label)),
			[
				'Undo',
				'Redo',
				'- Cut',
				'Copy',
				'Paste',
				'- Find',
				'Replace',
				'- Find in Files',
				'Replace in Files',
				'- Toggle Line Comment',
				'Toggle Block Comment',
			],
		);
	});

	it('Selection zaznacza włączony tryb i proponuje drugi klawisz do dodawania kursora', async () => {
		const switches = (): string[] => bar.entries.filter(({ label }) => label.startsWith('Switch')).map(({ label }) => label),
			row = (): string => text(menu(theme, bar, 24).at(-2)!);
		bar.openBarMenu(BAR_MENUS[2]);
		assert.deepEqual(switches(), ['Switch to Ctrl+Click for Multi-Cursor']);
		assert.match(row(), /^│ Column Selection Mode /);
		await settings.toggleMultiCursorModifier();
		await settings.updateValue('editor.columnSelection', true);
		bar.openBarMenu(BAR_MENUS[2]);
		assert.deepEqual(switches(), ['Switch to Alt+Click for Multi-Cursor']);
		assert.match(row(), /^│✓ Column Selection Mode /);
		assert.equal(new Set(menu(theme, bar, 24).map(line => text(line).length)).size, 1, 'ramka ma równe brzegi');
		assert.deepEqual(settings.editorOptions, { columnSelection: true, multiCursorModifier: 'ctrlCmd' });
	});

	const clipboardCases: readonly (readonly [place: string, keys: readonly string[], commands: readonly string[]])[] = [
		['bez fokusu w tekście', [], []],
		[
			'edytor i pola tekstowe',
			[EditorContextKeys.textInputFocus.key],
			['editor.action.clipboardCutAction', 'editor.action.clipboardCopyAction', 'editor.action.clipboardPasteAction'],
		],
		['eksplorator bez zaznaczenia', ['filesExplorerFocus'], []],
		[
			'eksplorator',
			['filesExplorerFocus', 'explorerItemSelected', 'fileCopied'],
			['filesExplorer.cut', 'filesExplorer.copy', 'filesExplorer.paste'],
		],
		['terminal', ['terminalFocus'], ['workbench.action.terminal.paste']],
		[
			'terminal z zaznaczeniem',
			['terminalFocus', 'terminalTextSelected'],
			['workbench.action.terminal.copySelection', 'workbench.action.terminal.paste'],
		],
		['wyniki szukania', ['fileMatchOrMatchFocus'], ['search.action.copyMatch']],
		['lista skrótów', ['keybindingFocus'], ['keybindings.editor.copyKeybindingEntry']],
	];
	for (const [place, keys, commands] of clipboardCases) {
		it(`Cut, Copy i Paste dotyczą miejsca z fokusem: ${place}`, () => {
			for (const key of keys) {
				contextKeys.createKey(key, true);
			}
			bar.openBarMenu(BAR_MENUS[1]);
			const clipboard = bar.entries.filter(({ label }) => ['Cut', 'Copy', 'Paste'].includes(label));
			assert.deepEqual(
				clipboard.map(({ label }) => label),
				['Cut', 'Copy', 'Paste'],
			);
			assert.deepEqual(
				clipboard.filter(({ isEnabled }) => isEnabled).map(({ id }) => id),
				commands,
			);
		});
	}
});
