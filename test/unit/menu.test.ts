import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { MenuContext, registerFileMenu, registerMenu } from '../../src/client/menu/fileMenu.js';
import { MenuBar } from '../../src/client/menu/menuBar.js';
import { menu, titleBar } from '../../src/client/menu/renderer.js';
import { characterKey, type KeyEvent } from '../../src/client/terminal/input.js';
import type { Row } from '../../src/client/terminal/screen.js';
import type { Theme } from '../../src/client/theme.js';
import { MenuId } from '../../src/upstream/commands.js';
import { ContextKeyService, Event, type IConfigurationService } from '../../src/upstream/editor.js';
import type { IKeybindingService } from '../../src/upstream/keybindings.js';
import type { ICommandService } from '../../src/upstream/quickInput.js';

registerFileMenu();
const theme = { color: () => '#000000' } as unknown as Theme;
const press = (key: string): KeyEvent => ({ ...characterKey('a'), key });
const text = (row: Row): string => row.map(span => span.text).join('');

describe('menu File', () => {
	let contextKeys: ContextKeyService, bar: MenuBar, executed: string[];
	const focused = (): string | undefined => bar.focused?.label;

	beforeEach(() => {
		contextKeys = new ContextKeyService({
			getValue: () => ({}),
			onDidChangeConfiguration: Event.None,
		} as unknown as IConfigurationService);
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
		bar.open();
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
		bar.open();
		bar.pressMnemonic('f');
		assert.equal(focused(), 'Open Folder...');
		bar.pressMnemonic('F');
		assert.equal(focused(), 'Close Folder');
		assert.deepEqual(executed, []);
		bar.pressMnemonic('e');
		assert.deepEqual(executed, ['explorer.newFolder']);
	});

	it('litera niedostępnej pozycji niczego nie robi', () => {
		bar.open();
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
		tabMenu.open();
		tabMenu.handleKey(press('enter'));
		assert.deepEqual(calls, [
			['zamknij', tab],
			['workbench.action.files.newUntitledFile', undefined],
		]);
		assert.equal(calls[0]![1], tab, 'ta sama karta, a nie jej kopia');
	});

	it('w niskim oknie pokazuje wybraną pozycję', () => {
		bar.open();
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
		assert.match(text(titleBar(theme, 60, 'zly\x1b[2J - projekt', false, {})), /^ File +zly␛\[2J - projekt +$/);
		assert.equal(text(titleBar(theme, 30, 'x'.repeat(100), true, {})).length, 30);
	});
});
