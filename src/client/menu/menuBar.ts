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
	/** Skrót polecenia, który działa w bieżącym miejscu. */
	keyLabel(command: string): string;
	/** `context` to miejsce, na którym otwarto menu, np. karta. */
	run(command: string, context: unknown): void;
}

const MNEMONIC_MARK = '&&';

/** Menu z paska na górze okna. */
export interface BarMenu {
	readonly id: MenuId;
	readonly name: string;
}
/** Od lewej, w kolejności z VS Code (`menubar.contribution.ts`). */
export const BAR_MENUS: readonly BarMenu[] = [
	{ id: MenuId.MenubarFileMenu, name: 'File' },
	{ id: MenuId.MenubarEditMenu, name: 'Edit' },
	{ id: MenuId.MenubarSelectionMenu, name: 'Selection' },
];

/**
 * Otwarte menu: jedno z paska albo menu pod prawym przyciskiem myszy. Pozycje, ich kolejność i dostępność podaje rejestr
 * menu z VS Code.
 */
export class MenuBar implements MenuState {
	private readonly menus: MenuService;
	private items: readonly MenuEntry[] | undefined;
	private focusedIndex = 0;
	private context: unknown;
	/** Otwarte menu z paska. Menu pod prawym przyciskiem nim nie jest. */
	barMenu: BarMenu | undefined;
	readonly viewport = new ListViewport();
	/** Tu ma być lewy górny róg menu, o ile się tam zmieści. */
	origin: Point = { x: 0, y: 0 };

	constructor(private readonly host: MenuBarHost) {
		this.menus = new MenuService(host.commands, host.keybindings, new InMemoryStorageService());
	}

	get isOpen(): boolean {
		return this.items !== undefined;
	}
	/** Pozycje otwartego menu. */
	get entries(): readonly MenuEntry[] {
		return this.items ?? [];
	}
	get focused(): MenuEntry | undefined {
		return this.items?.[this.focusedIndex];
	}

	/** Menu wisi pod swoją nazwą na pasku. */
	openBarMenu(menu = BAR_MENUS[0]!): void {
		const x = BAR_MENUS.slice(0, BAR_MENUS.indexOf(menu)).reduce((sum, { name }) => sum + barMenuWidth(name), 0);
		this.open(menu.id, { x, y: TITLE_BAR_ROWS });
		this.barMenu = menu;
	}
	/** Dostępność pozycji zależy od miejsca, w którym był fokus. */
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

	/** Uruchamia dopiero puszczenie przycisku. Po „Exit” trafiłoby ono już do powłoki użytkownika. */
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

	/** Gdy menu jest otwarte, wszystkie klawisze należą do niego. */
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

	/** Litera wybiera pozycję. Gdy ma ją kilka pozycji, tylko przechodzi do następnej z nich, jak w VS Code. */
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

	/** Pomija niedostępne pozycje i przechodzi przez końce listy. */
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

/** Część poleceń ma w menu inną nazwę niż w palecie, np. „Column Selection Mode” zamiast „Toggle Column Selection Mode”. */
function menuTitle({ title }: MenuItemAction['item'] | SubmenuItemAction['item']): string {
	return typeof title === 'string' ? title : (title.mnemonicTitle ?? title.value);
}

function parseMnemonic(title: string): { label: string; mnemonic: number } {
	return { label: title.replace(MNEMONIC_MARK, ''), mnemonic: title.indexOf(MNEMONIC_MARK) };
}
