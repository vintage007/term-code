export interface RowRules<Row> {
	/** The list recognizes the same line by it after a refresh. */
	keyOf(row: Row): string;
	/** E.g. a commit message cannot be selected. */
	canFocus(row: Row): boolean;
	/** The line that is selected until the user points to another. */
	isDefault(row: Row): boolean;
}

/** The lines of a list in which one is selected and stays selected also after a refresh. */
export class RowList<Row> {
	private focusedKey: string | undefined;

	constructor(
		private visible: readonly Row[],
		private readonly rules: RowRules<Row>,
	) {}

	/** From top to bottom. */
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

	/** The same line stays, or the next one in its place when it no longer exists. */
	replace(rows: readonly Row[]): void {
		const index = this.focusedIndex;
		if (this.visible.some(row => this.rules.isDefault(row))) {
			// The selected line may also be one that nobody pointed to.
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
	/** The list will have different content, so the default line applies again. */
	forgetFocus(): void {
		this.focusedKey = undefined;
	}
	/** Returns `false` when there is no further line in this direction. */
	move(delta: number): boolean {
		const { focusedIndex } = this,
			direction = delta > 0 ? 1 : -1;
		this.focus(this.nearest(focusedIndex + delta, direction) ?? this.nearest(focusedIndex + delta, direction === 1 ? -1 : 1));
		return this.focusedIndex !== focusedIndex;
	}
	/** The first line from the given place that can be selected. */
	nearest(index: number, direction: 1 | -1): Row | undefined {
		for (let i = Math.max(0, Math.min(index, this.visible.length - 1)); this.visible[i]; i += direction) {
			if (this.rules.canFocus(this.visible[i]!)) {
				return this.visible[i];
			}
		}
		return undefined;
	}
}
