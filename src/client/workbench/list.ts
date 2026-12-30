/** Lista z rozwijanymi pozycjami na pasku bocznym. Obsługują ją polecenia `list.*` z VS Code. */
export interface ListView {
	readonly pageSize: number;
	move(delta: number): void;
	/** Przewija bez zmiany wybranej pozycji. `y` to wiersz widoku pod wskaźnikiem myszy. */
	scroll(lines: number, y: number): void;
	/** Strzałka w lewo: zwija pozycję albo przechodzi do nadrzędnej. */
	collapseOrFocusParent(): void;
	/** Strzałka w prawo: rozwija pozycję albo przechodzi do pierwszej podrzędnej. */
	expandOrFocusChild(): void | Promise<void>;
}

/** Widoczna część listy. Podąża za wybraną pozycją, dopóki użytkownik nie przewinie listy kółkiem myszy. */
export class ListViewport {
	private top = 0;
	private isFollowing = true;

	/** Pierwszy wiersz widoczny w ostatniej klatce. */
	get firstVisible(): number {
		return this.top;
	}

	/** Kółko myszy przewija listę także tak, że wybranej pozycji nie widać. */
	scroll(lines: number): void {
		this.top += lines;
		this.isFollowing = false;
	}
	/** Wybór się zmienił, więc wybrana pozycja znów ma być widoczna. */
	follow(): void {
		this.isFollowing = true;
	}
	/** Odsłania wiersze aż do `last`, o ile `first` też zostanie widoczny. */
	reveal(first: number, last: number, visible: number): void {
		this.top = Math.min(first, Math.max(this.top, last - visible + 1));
	}
	/** Wraca na początek, bo lista ma nową zawartość. */
	reset(): void {
		this.top = 0;
		this.isFollowing = true;
	}

	/** Pierwszy widoczny wiersz. Przewija tylko tyle, żeby pozycja `focused` była widoczna; -1 oznacza brak wybranej. */
	update(focused: number, visible: number, count: number): number {
		const top = focused < 0 || !this.isFollowing ? this.top : Math.min(focused, Math.max(this.top, focused - visible + 1));
		return (this.top = Math.max(0, Math.min(top, count - visible)));
	}
}
