export interface RowRules<Row> {
	/** Po nim lista rozpoznaje ten sam wiersz po odświeżeniu. */
	keyOf(row: Row): string;
	/** Np. opisu commita wybrać się nie da. */
	canFocus(row: Row): boolean;
	/** Wiersz, który jest wybrany, dopóki użytkownik nie wskaże innego. */
	isDefault(row: Row): boolean;
}

/** Wiersze listy, w której jeden jest wybrany i zostaje wybrany także po jej odświeżeniu. */
export class RowList<Row> {
	private focusedKey: string | undefined;

	constructor(
		private visible: readonly Row[],
		private readonly rules: RowRules<Row>,
	) {}

	/** Od góry do dołu. */
	get rows(): readonly Row[] {
		return this.visible;
	}
	get focused(): Row {
		return (
			this.visible.find(row => this.rules.canFocus(row) && this.rules.keyOf(row) === this.focusedKey) ??
			this.visible.find(row => this.rules.isDefault(row)) ??
			this.visible[0]!
		);
	}
	get focusedIndex(): number {
		return this.visible.indexOf(this.focused);
	}

	/** Zostaje ten sam wiersz, a gdy go już nie ma, następny na jego miejscu. */
	replace(rows: readonly Row[]): void {
		const index = this.focusedIndex;
		if (this.visible.some(row => this.rules.isDefault(row))) {
			// Wybrany bywa też wiersz, którego nikt nie wskazał.
			this.focus(this.focused);
		}
		this.visible = rows;
		if (this.focusedKey !== undefined && !rows.some(row => this.rules.keyOf(row) === this.focusedKey)) {
			this.focus(this.nearest(index, 1) ?? this.nearest(index, -1));
		}
	}

	focus(row: Row | undefined): void {
		if (row && this.rules.canFocus(row)) {
			this.focusedKey = this.rules.keyOf(row);
		}
	}
	/** Lista będzie miała inną zawartość, więc znowu obowiązuje wiersz domyślny. */
	forgetFocus(): void {
		this.focusedKey = undefined;
	}
	/** Zwraca `false`, gdy w tę stronę nie ma już żadnego wiersza. */
	move(delta: number): boolean {
		const { focusedIndex } = this,
			direction = delta > 0 ? 1 : -1;
		this.focus(this.nearest(focusedIndex + delta, direction) ?? this.nearest(focusedIndex + delta, direction === 1 ? -1 : 1));
		return this.focusedIndex !== focusedIndex;
	}
	/** Pierwszy wiersz od podanego miejsca, który da się wybrać. */
	nearest(index: number, direction: 1 | -1): Row | undefined {
		for (let i = Math.max(0, Math.min(index, this.visible.length - 1)); this.visible[i]; i += direction) {
			if (this.rules.canFocus(this.visible[i]!)) {
				return this.visible[i];
			}
		}
		return undefined;
	}
}
