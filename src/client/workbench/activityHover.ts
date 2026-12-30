import type { MouseTarget } from '../terminal/mouse.js';

/** Tyle wskaźnik musi stać na ikonie, zanim pasek się otworzy. Domyślne `workbench.hover.delay` z VS Code. */
const HOVER_DELAY_MS = 300;

/** Ikona widoku na pasku aktywności. */
export class ActivityTarget<View> implements MouseTarget {
	constructor(
		readonly view: View,
		readonly click: () => void,
	) {}
}

/** Otwiera schowany pasek boczny, gdy wskaźnik zatrzyma się na ikonie widoku. */
export class ActivityHover<View> {
	/** Wskaźnik był już poza ikonami. Bez tego pasek schowany kliknięciem w ikonę otworzyłby się od razu z powrotem. */
	private hasLeft = false;
	private hovered: View | undefined;
	private timer: NodeJS.Timeout | undefined;

	constructor(private readonly open: (view: View) => void) {}

	/** Wskaźnik jest nad tą ikoną albo nad żadną. */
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

	/** Naciśnięto przycisk albo pasek zmienił stan, więc wskazywanie zaczyna się od nowa. */
	reset(): void {
		clearTimeout(this.timer);
		this.hovered = undefined;
		this.hasLeft = false;
	}
}
