import { MenuId, MenuService } from '../../upstream/commands.js';
import { InMemoryStorageService, type ContextKeyService } from '../../upstream/editor.js';
import type { ICommandService } from '../../upstream/quickInput.js';
import type { IKeybindingService } from '../../upstream/keybindings.js';
import type { KeyEvent } from '../terminal/input.js';
import type { MouseTarget, Point } from '../terminal/mouse.js';
import { ListViewport } from '../workbench/list.js';
import { TITLE_BAR_ROWS, type MenuEntry, type MenuState } from './renderer.js';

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

/** Menu „File” na pasku wisi tuż pod nim. */
const MENU_BAR_ORIGIN: Point = { x: 0, y: TITLE_BAR_ROWS };

/**
 * Otwarte menu: „File” z paska albo menu pod prawym przyciskiem myszy. Pozycje, ich kolejność i dostępność podaje rejestr
 * menu z VS Code.
 */
export class MenuBar implements MenuState {
	private readonly menus: MenuService;
	private items: readonly MenuEntry[] | undefined;
	private focusedIndex = 0;
	private context: unknown;
	readonly viewport = new ListViewport();
	/** Tu ma być lewy górny róg menu, o ile się tam zmieści. */
	origin = MENU_BAR_ORIGIN;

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

	get isFileMenuOpen(): boolean {
		return this.isOpen && this.origin === MENU_BAR_ORIGIN;
	}

	/** Dostępność pozycji zależy od miejsca, w którym był fokus. */
	open(menu = MenuId.MenubarFileMenu, origin = MENU_BAR_ORIGIN, context?: unknown): void {
		const groups = this.menus.getMenuActions(menu, this.host.contextKeys);
		this.origin = origin;
		this.context = context;
		this.items = groups.flatMap(([, actions], group) =>
			actions.map((action, i) => ({
				id: action.id,
				...parseMnemonic(action.label),
				keyLabel: this.host.keyLabel(action.id),
				isEnabled: action.enabled,
				startsGroup: group > 0 && i === 0,
			})),
		);
		this.viewport.reset();
		this.focusedIndex = -1;
		this.move(1);
	}
	close(): void {
		this.items = undefined;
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

function parseMnemonic(title: string): { label: string; mnemonic: number } {
	return { label: title.replace(MNEMONIC_MARK, ''), mnemonic: title.indexOf(MNEMONIC_MARK) };
}
