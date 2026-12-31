/** A list with expandable items on the side bar. The `list.*` commands from VS Code operate it. */
export interface ListView {
	readonly pageSize: number;
	move(delta: number): void;
	/** Scrolls without changing the selected item. `y` is the line of the view under the mouse pointer. */
	scroll(lines: number, y: number): void;
	/** The left arrow: collapses an item or goes to its parent. */
	collapseOrFocusParent(): void;
	/** The right arrow: expands an item or goes to its first child. */
	expandOrFocusChild(): void | Promise<void>;
}

/** The visible part of the list. It follows the selected item until the user scrolls the list with the mouse wheel. */
export class ListViewport {
	private top = 0;
	private isFollowing = true;

	/** The first line visible in the last frame. */
	get firstVisible(): number {
		return this.top;
	}

	/** The mouse wheel can also scroll the list so that the selected item is not visible. */
	scroll(lines: number): void {
		this.top += lines;
		this.isFollowing = false;
	}
	/** The selection changed, so the selected item should be visible again. */
	follow(): void {
		this.isFollowing = true;
	}
	/** Reveals lines up to `last`, as long as `first` also stays visible. */
	reveal(first: number, last: number, visible: number): void {
		this.top = Math.min(first, Math.max(this.top, last - visible + 1));
	}
	/** Goes back to the start, because the list has new content. */
	reset(): void {
		this.top = 0;
		this.isFollowing = true;
	}

	/** The first visible line. Scrolls only as much as needed for the item `focused` to be visible; -1 means that none is selected. */
	update(focused: number, visible: number, count: number): number {
		const top = focused < 0 || !this.isFollowing ? this.top : Math.min(focused, Math.max(this.top, focused - visible + 1));
		return (this.top = Math.max(0, Math.min(top, count - visible)));
	}
}
