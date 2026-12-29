/** Lista z rozwijanymi pozycjami na pasku bocznym. Obsługują ją polecenia `list.*` z VS Code. */
export interface ListView {
	readonly pageSize: number;
	move(delta: number): void;
	/** Strzałka w lewo: zwija pozycję albo przechodzi do nadrzędnej. */
	collapseOrFocusParent(): void;
	/** Strzałka w prawo: rozwija pozycję albo przechodzi do pierwszej podrzędnej. */
	expandOrFocusChild(): void | Promise<void>;
}
