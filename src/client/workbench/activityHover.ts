import type { MouseTarget } from '../terminal/mouse.js';

/** How long the pointer must stay on an icon before the bar opens. The default `workbench.hover.delay` from VS Code. */
const HOVER_DELAY_MS = 300;

/** The icon of a view on the activity bar. */
export class ActivityTarget<View> implements MouseTarget {
	constructor(
		readonly view: View,
		readonly click: () => void,
	) {}
}

/** Opens a hidden side bar when the pointer stops on the icon of a view. */
export class ActivityHover<View> {
	/** The pointer has already been outside the icons. Without this, a bar hidden by clicking an icon would open right back. */
	private hasLeft = false;
	private hovered: View | undefined;
	private timer: NodeJS.Timeout | undefined;

	constructor(private readonly open: (view: View) => void) {}

	/** The pointer is over this icon or over none. */
	move(view: View | undefined): void {
		this.hasLeft ||= view === undefined;
		if (view === this.hovered || !this.hasLeft) {
			return;
		}
		clearTimeout(this.timer);
		this.hovered = view;
		if (view !== undefined) {
			this.timer = setTimeout(() => {
				this.reset();
				this.open(view);
			}, HOVER_DELAY_MS);
		}
	}

	/** A button was pressed or the bar changed its state, so pointing starts over. */
	reset(): void {
		clearTimeout(this.timer);
		this.hovered = undefined;
		this.hasLeft = false;
	}
}
