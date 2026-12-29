import type { MouseEvent, MouseTarget } from '../terminal/mouse.js';

/** Część paska kart. Karta upuszczona tutaj dostanie pozycję `index`. */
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

/** Karta, którą można przeciągnąć w inne miejsce paska. */
export class TabMouse extends TabPlace {
	private targetIndex: number | undefined;

	constructor(
		index: number,
		handlers: Pick<MouseTarget, 'press' | 'click'>,
		private readonly move: (index: number) => void,
	) {
		super(index, handlers);
	}

	/** Pozycja, którą dostanie przeciągana karta, gdy użytkownik puści przycisk. */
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
