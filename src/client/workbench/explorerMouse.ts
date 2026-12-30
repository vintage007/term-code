import type { MouseEvent, MouseTarget } from '../terminal/mouse.js';
import { folderOf, isWithin, type ExplorerItem } from './explorer.js';

export interface ExplorerMouseHost extends Pick<MouseTarget, 'press' | 'click'> {
	expand(folder: ExplorerItem): void;
	/** Reveals the next line when the item is at the edge of the list. Returns `false` when there is nothing to reveal. */
	scrollAtEdge(item: ExplorerItem): boolean;
	/** The button was released over a folder to which the item can be moved. */
	drop(item: ExplorerItem, folder: ExplorerItem): void;
}

/** How long one must stay over a collapsed folder for it to expand, as in VS Code (`abstractTree.ts`). */
const EXPAND_DELAY_MS = 500;

/**
 * The mouse on an item of the file tree. Replaces `FileDragAndDrop` from `explorerViewer.ts` in VS Code, which works on DOM elements. The
 * rules for where an item can be dropped are from there.
 */
export class ExplorerItemMouse implements MouseTarget {
	private isDragging = false;
	private folder: ExplorerItem | undefined;
	private hoveredItem: ExplorerItem | undefined;
	/** From this moment the folder under the pointer may expand. None means that it has already tried. */
	private expandTime: number | undefined;

	constructor(
		/** The root folder also reacts on the header and below the list. */
		readonly item: ExplorerItem,
		private readonly host: ExplorerMouseHost,
	) {}

	/** The dragged item will go here when the user releases the button. */
	get dropFolder(): ExplorerItem | undefined {
		return this.folder;
	}

	press(event: MouseEvent): void {
		this.host.press?.(event);
	}

	click(event: MouseEvent): void {
		// Going back to the start cancels the drag, and does not open the file.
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

	/** Returns `true` as long as the folder is waiting to expand. */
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

/** The folder that an item dropped on `target` will go to. None means that it is already there or cannot go there. */
function dropFolder(item: ExplorerItem, target: ExplorerItem): ExplorerItem | undefined {
	const folder = folderOf(target);
	return folder === item.parent || isWithin(folder, item) ? undefined : folder;
}
