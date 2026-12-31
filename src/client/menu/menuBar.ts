import { MenuId, MenuService, type MenuItemAction, type SubmenuItemAction } from '../../upstream/commands.js';
import { InMemoryStorageService, type ContextKeyService } from '../../upstream/editor.js';
import type { ICommandService } from '../../upstream/quickInput.js';
import type { IKeybindingService } from '../../upstream/keybindings.js';
import type { KeyEvent } from '../terminal/input.js';
import type { MouseTarget, Point } from '../terminal/mouse.js';
import { ListViewport } from '../workbench/list.js';
import { barMenuWidth, TITLE_BAR_ROWS, type MenuEntry, type MenuState } from './renderer.js';

export interface MenuBarHost {
	readonly contextKeys: ContextKeyService;
	readonly keybindings: IKeybindingService;
	readonly commands: ICommandService;
	/** The command's shortcut that works at the current place. */
	keyLabel(command: string): string;
	/** `context` is the place on which the menu was opened, e.g. a tab. */
	run(command: string, context: unknown): void;
}

const MNEMONIC_MARK = '&&';

/** The menus on the bar at the top of the window. */
export interface BarMenu {
	readonly id: MenuId;
	readonly name: string;
}
/** From the left, in the order from VS Code (`menubar.contribution.ts`). */
export const BAR_MENUS: readonly BarMenu[] = [
	{ id: MenuId.MenubarFileMenu, name: 'File' },
	{ id: MenuId.MenubarEditMenu, name: 'Edit' },
	{ id: MenuId.MenubarSelectionMenu, name: 'Selection' },
];

/**
 * An open menu: one from the bar or a right-click menu. The items, their order and availability come from the menu registry of VS Code.
 */
export class MenuBar implements MenuState {
	private readonly menus: MenuService;
	private items: readonly MenuEntry[] | undefined;
	private focusedIndex = 0;
	private context: unknown;
	/** An open menu from the bar. A right-click menu is not one. */
	barMenu: BarMenu | undefined;
	readonly viewport = new ListViewport();
	/** The top left corner of the menu should be here, if it fits. */
	origin: Point = { x: 0, y: 0 };

	constructor(private readonly host: MenuBarHost) {
		this.menus = new MenuService(host.commands, host.keybindings, new InMemoryStorageService());
	}

	get isOpen(): boolean {
		return this.items !== undefined;
	}
	/** The items of the open menu. */
	get entries(): readonly MenuEntry[] {
		return this.items ?? [];
	}
	get focused(): MenuEntry | undefined {
		return this.items?.[this.focusedIndex];
	}

	/** The menu hangs below its name on the bar. */
	openBarMenu(menu = BAR_MENUS[0]!): void {
		const x = BAR_MENUS.slice(0, BAR_MENUS.indexOf(menu)).reduce((sum, { name }) => sum + barMenuWidth(name), 0);
		this.open(menu.id, { x, y: TITLE_BAR_ROWS });
		this.barMenu = menu;
	}
	/** The availability of an item depends on the place that had the focus. */
	open(menu: MenuId, origin: Point, context?: unknown): void {
		const groups = this.menus.getMenuActions(menu, this.host.contextKeys);
		this.barMenu = undefined;
		this.origin = origin;
		this.context = context;
		this.items = groups.flatMap(([, actions], group) =>
			actions.map((action, i) => ({
				id: action.id,
				...parseMnemonic(menuTitle(action.item)),
				keyLabel: this.host.keyLabel(action.id),
				isEnabled: action.enabled,
				isChecked: action.checked ?? false,
				startsGroup: group > 0 && i === 0,
			})),
		);
		this.viewport.reset();
		this.focusedIndex = -1;
		this.move(1);
	}
	close(): void {
		this.items = undefined;
		this.barMenu = undefined;
		this.context = undefined;
	}

	/** Only releasing the button runs it. After "Exit" the release would already reach the user's shell. */
	readonly target = (entry: MenuEntry): MouseTarget => {
		const focus = (): void => {
			if (entry.isEnabled) {
				this.focusIndex(this.entries.indexOf(entry));
			}
		};
		return {
			press: focus,
			click: () => {
				if (entry.isEnabled) {
					focus();
					this.runFocused();
				}
			},
		};
	};

	/** When a menu is open, all keys belong to it. */
	handleKey({ key, alt, ctrl }: KeyEvent): void {
		if (key === 'escape' || key === 'f10') {
			this.close();
		} else if (key === 'down') {
			this.move(1);
		} else if (key === 'up') {
			this.move(-1);
		} else if (key === 'home' || key === 'end') {
			this.focusedIndex = key === 'home' ? -1 : this.entries.length;
			this.move(key === 'home' ? 1 : -1);
		} else if (key === 'enter' || key === 'space') {
			this.runFocused();
		} else if (this.barMenu && (key === 'left' || key === 'right')) {
			const index = BAR_MENUS.indexOf(this.barMenu) + (key === 'right' ? 1 : -1);
			this.openBarMenu(BAR_MENUS.at(index % BAR_MENUS.length));
		} else if (alt && !ctrl) {
			this.pressMnemonic(key);
		}
	}

	/** A letter chooses an item. When several items have it, it only goes to the next of them, as in VS Code. */
	pressMnemonic(char: string): void {
		const matching = this.entries.filter(
			({ isEnabled, label, mnemonic }) => isEnabled && label[mnemonic]?.toLowerCase() === char.toLowerCase(),
		);
		if (!matching.length) {
			return;
		}
		const next = matching.find(entry => this.entries.indexOf(entry) > this.focusedIndex) ?? matching[0]!;
		this.focusIndex(this.entries.indexOf(next));
		if (matching.length === 1) {
			this.runFocused();
		}
	}

	/** Skips unavailable items and wraps around the ends of the list. */
	private move(delta: 1 | -1): void {
		const count = this.entries.length;
		for (let i = 1; i <= count; i++) {
			const index = (this.focusedIndex + delta * i + count * 2) % count;
			if (this.entries[index]!.isEnabled) {
				this.focusIndex(index);
				return;
			}
		}
	}

	private focusIndex(index: number): void {
		this.focusedIndex = index;
		this.viewport.follow();
	}

	private runFocused(): void {
		const { focused, context } = this;
		this.close();
		if (focused) {
			this.host.run(focused.id, context);
		}
	}
}

/**
 * Some commands have a different name in the menu than in the palette, e.g. "Column Selection Mode" instead of "Toggle Column Selection
 * Mode".
 */
function menuTitle({ title }: MenuItemAction['item'] | SubmenuItemAction['item']): string {
	return typeof title === 'string' ? title : (title.mnemonicTitle ?? title.value);
}

function parseMnemonic(title: string): { label: string; mnemonic: number } {
	return { label: title.replace(MNEMONIC_MARK, ''), mnemonic: title.indexOf(MNEMONIC_MARK) };
}
