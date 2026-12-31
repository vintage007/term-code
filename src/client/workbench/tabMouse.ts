import type { MouseEvent, MouseTarget } from '../terminal/mouse.js';

/** A part of the tab bar. A tab dropped here gets the position `index`. */
export class TabPlace implements MouseTarget {
	readonly press: MouseTarget['press'];
	readonly click: MouseTarget['click'];

	constructor(
		readonly index: number,
		{ press, click }: Pick<MouseTarget, 'press' | 'click'>,
	) {
		this.press = press;
		this.click = click;
	}
}

/** A tab that can be dragged to another place on the bar. */
export class TabMouse extends TabPlace {
	private targetIndex: number | undefined;

	constructor(
		index: number,
		handlers: Pick<MouseTarget, 'press' | 'click'>,
		private readonly move: (index: number) => void,
	) {
		super(index, handlers);
	}

	/** The position that the dragged tab will get when the user releases the button. */
	get dropIndex(): number | undefined {
		return this.targetIndex;
	}

	drag({ button }: MouseEvent, over: MouseTarget | undefined): boolean {
		const isMoved = button === 'left' && over instanceof TabPlace && over.index !== this.index;
		this.targetIndex = isMoved ? over.index : undefined;
		return false;
	}

	release(): void {
		if (this.targetIndex !== undefined) {
			this.move(this.targetIndex);
		}
	}
}
