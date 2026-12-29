import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { registerFileMenu } from '../../src/client/menu/fileMenu.js';
import { MenuBar } from '../../src/client/menu/menuBar.js';
import { menu, titleBar } from '../../src/client/menu/renderer.js';
import { characterKey, type KeyEvent } from '../../src/client/terminal/input.js';
import type { Row } from '../../src/client/terminal/screen.js';
import type { Theme } from '../../src/client/theme.js';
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

	it('w niskim oknie pokazuje wybraną pozycję', () => {
		bar.open();
		bar.handleKey(press('up'));
		const view = menu(theme, { entries: bar.entries, focused: bar.focused, maxRows: 6, scrollTop: 0 });
		assert.equal(view.rows.length, 6);
		assert.match(text(view.rows[4]!), /^│ Exit +Ctrl\+K X │$/);
		assert.equal(new Set(view.rows.map(row => text(row).length)).size, 1, 'ramka ma równe brzegi');
	});

	it('pasek zamienia znaki sterujące i mieści się w szerokości', () => {
		assert.match(text(titleBar(theme, 60, 'zly\x1b[2J - projekt', false)), /^ File +zly␛\[2J - projekt +$/);
		assert.equal(text(titleBar(theme, 30, 'x'.repeat(100), true)).length, 30);
	});
});
