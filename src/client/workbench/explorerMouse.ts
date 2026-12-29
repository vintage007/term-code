import type { MouseEvent, MouseTarget } from '../terminal/mouse.js';
import { folderOf, isWithin, type ExplorerItem } from './explorer.js';

export interface ExplorerMouseHost extends Pick<MouseTarget, 'press' | 'click'> {
	expand(folder: ExplorerItem): void;
	/** Odsłania następny wiersz, gdy pozycja jest na krawędzi listy. Zwraca `false`, gdy nie ma czego odsłonić. */
	scrollAtEdge(item: ExplorerItem): boolean;
	/** Puszczono przycisk nad katalogiem, do którego można przenieść pozycję. */
	drop(item: ExplorerItem, folder: ExplorerItem): void;
}

/** Tyle trzeba zatrzymać się nad zwiniętym katalogiem, żeby się rozwinął, jak w VS Code (`abstractTree.ts`). */
const EXPAND_DELAY_MS = 500;

/**
 * Mysz na pozycji drzewa plików. Zastępuje `FileDragAndDrop` z `explorerViewer.ts` w VS Code, które działa na elementach
 * DOM. Reguły, dokąd można upuścić pozycję, są stamtąd.
 */
export class ExplorerItemMouse implements MouseTarget {
	private isDragging = false;
	private folder: ExplorerItem | undefined;
	private hoveredItem: ExplorerItem | undefined;
	/** Od tej chwili katalog pod wskaźnikiem może się rozwinąć. Brak oznacza, że już próbował. */
	private expandTime: number | undefined;

	constructor(
		/** Główny katalog reaguje też na nagłówku i pod listą. */
		readonly item: ExplorerItem,
		private readonly host: ExplorerMouseHost,
	) {}

	/** Tu trafi przeciągana pozycja, gdy użytkownik puści przycisk. */
	get dropFolder(): ExplorerItem | undefined {
		return this.folder;
	}

	press(event: MouseEvent): void {
		this.host.press?.(event);
	}

	click(event: MouseEvent): void {
		// Powrót na początek rezygnuje z przeciągania, a nie otwiera plik.
		if (!this.isDragging) {
			this.host.click?.(event);
		}
	}

	drag({ button }: MouseEvent, over: MouseTarget | undefined): boolean {
		if (button !== 'left' || !this.item.parent) {
			return false;
		}
		const target = over instanceof ExplorerItemMouse ? over.item : undefined;
		this.isDragging ||= target !== this.item;
		this.folder = target && dropFolder(this.item, target);
		if (!target || !this.isDragging) {
			this.hoveredItem = undefined;
			return false;
		}
		const isWaiting = this.expandAfterDelay(target);
		return this.host.scrollAtEdge(target) || isWaiting;
	}

	release(): void {
		if (this.folder) {
			this.host.drop(this.item, this.folder);
		}
	}

	/** Zwraca `true`, dopóki katalog czeka na rozwinięcie. */
	private expandAfterDelay(target: ExplorerItem): boolean {
		if (target !== this.hoveredItem) {
			this.hoveredItem = target;
			this.expandTime = Date.now() + EXPAND_DELAY_MS;
		}
		if (this.folder !== target || target.isExpanded || this.expandTime === undefined) {
			return false;
		}
		if (Date.now() < this.expandTime) {
			return true;
		}
		this.expandTime = undefined;
		this.host.expand(target);
		return false;
	}
}

/** Katalog, do którego trafi pozycja upuszczona na `target`. Brak oznacza, że już w nim jest albo nie może tam trafić. */
function dropFolder(item: ExplorerItem, target: ExplorerItem): ExplorerItem | undefined {
	const folder = folderOf(target);
	return folder === item.parent || isWithin(folder, item) ? undefined : folder;
}
