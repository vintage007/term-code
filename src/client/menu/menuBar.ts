import { MenuId, MenuService } from '../../upstream/commands.js';
import { InMemoryStorageService, type ContextKeyService } from '../../upstream/editor.js';
import type { ICommandService } from '../../upstream/quickInput.js';
import type { IKeybindingService } from '../../upstream/keybindings.js';
import type { KeyEvent } from '../terminal/input.js';
import type { MenuEntry } from './renderer.js';

export interface MenuBarHost {
	readonly contextKeys: ContextKeyService;
	readonly keybindings: IKeybindingService;
	readonly commands: ICommandService;
	/** Skrót polecenia, który działa w bieżącym miejscu. */
	keyLabel(command: string): string;
	run(command: string): void;
}

const MNEMONIC_MARK = '&&';

/** Pasek z menu „File”. Pozycje, ich kolejność i dostępność podaje rejestr menu z VS Code. */
export class MenuBar {
	private readonly menus: MenuService;
	private items: readonly MenuEntry[] | undefined;
	private focusedIndex = 0;
	scrollTop = 0;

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

	/** Dostępność pozycji zależy od miejsca, w którym był fokus. */
	open(): void {
		const groups = this.menus.getMenuActions(MenuId.MenubarFileMenu, this.host.contextKeys);
		this.items = groups.flatMap(([, actions], group) =>
			actions.map((action, i) => ({
				id: action.id,
				...parseMnemonic(action.label),
				keyLabel: this.host.keyLabel(action.id),
				isEnabled: action.enabled,
				startsGroup: group > 0 && i === 0,
			})),
		);
		this.scrollTop = 0;
		this.focusedIndex = -1;
		this.move(1);
	}
	close(): void {
		this.items = undefined;
	}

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
		this.focusedIndex = this.entries.indexOf(next);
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
				this.focusedIndex = index;
				return;
			}
		}
	}

	private runFocused(): void {
		const { focused } = this;
		this.close();
		if (focused) {
			this.host.run(focused.id);
		}
	}
}

function parseMnemonic(title: string): { label: string; mnemonic: number } {
	return { label: title.replace(MNEMONIC_MARK, ''), mnemonic: title.indexOf(MNEMONIC_MARK) };
}
