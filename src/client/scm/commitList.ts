import type { GitChannelCommands, GitCommit, GitFileChange } from '../../shared/protocol.js';
import { RowList } from '../workbench/rowList.js';
import type { GraphCell, GraphNode } from './commitGraph.js';
import { shortId } from './messages.js';

/** Dwa commity, których pliki można porównać. */
export interface CommitRange {
	/** Bez niego wszystkie pliki są nowe, bo `modified` to pierwszy commit. */
	readonly original: string | undefined;
	readonly modified: string;
	/** Dopisek do nazwy na karcie, np. skrócony identyfikator. */
	readonly label: string;
	/** Opis nad każdą ze stron porównania. */
	readonly sideLabels: readonly [original: string, modified: string];
}

/** Zmiany, które wniósł commit. Scalający porównujemy z gałęzią, do której scalano, jak w VS Code. */
export const rangeOf = ({ id, parents: [parent] }: GitCommit): CommitRange => ({
	original: parent,
	modified: id,
	label: shortId(id),
	sideLabels: [parent === undefined ? '' : shortId(parent), shortId(id)],
});

/** Commit na liście. Klasa, bo po niej polecenie z menu poznaje, czego dotyczy. */
export class CommitRow {
	readonly kind = 'commit';
	constructor(
		readonly node: GraphNode,
		readonly range: CommitRange,
	) {}
	get commit(): GitCommit {
		return this.node.commit;
	}
}
/** Opis commita, stan wczytywania albo błąd. Nie da się go wybrać. */
interface NoteRow {
	readonly kind: 'note';
	readonly text: string;
	readonly passing: readonly GraphCell[];
	readonly isError: boolean;
}
export type HistoryRow =
	| { readonly kind: 'header' }
	/** Porównanie, o które poprosił użytkownik. */
	| { readonly kind: 'comparison'; readonly range: CommitRange }
	| CommitRow
	| NoteRow
	| { readonly kind: 'change'; readonly range: CommitRange; readonly change: GitFileChange; readonly passing: readonly GraphCell[] }
	/** Wczytuje starsze commity. */
	| { readonly kind: 'more' };

/** Pliki zmienione między commitami albo powód, dla którego ich nie ma. */
export type RangeChanges = GitChannelCommands['compare']['result'] | { readonly error: string };

const keyOfRange = ({ original = '', modified }: CommitRange): string => `${original}..${modified}`;
/** Ta sama zmiana ma też jedną kartę z porównaniem. */
export const keyOfChange = (range: CommitRange, { path }: GitFileChange): string => `${keyOfRange(range)}:${path}`;
function keyOf(row: HistoryRow): string {
	switch (row.kind) {
		case 'commit':
			return row.commit.id;
		case 'comparison':
			return `=${keyOfRange(row.range)}`;
		case 'change':
			return keyOfChange(row.range, row.change);
		default:
			return row.kind;
	}
}
const isParent = ({ kind }: HistoryRow): boolean => kind === 'commit' || kind === 'comparison' || kind === 'header';

export interface HistoryListTexts {
	/** Opis pod rozwiniętym commitem, już podzielony na wiersze. */
	details(node: GraphNode): readonly string[];
	readonly loading: string;
	readonly noChanges: string;
	readonly tooManyChanges: string;
}
export interface HistoryListContent {
	readonly nodes: readonly GraphNode[];
	/** Zamiast commitów, np. gdy jeszcze żadnego nie ma. */
	readonly note: { readonly text: string; readonly isError: boolean } | undefined;
	readonly hasMore: boolean;
}
const NOTHING: readonly GraphCell[] = [];

/** Sekcja „Graph”: nagłówek, commity i pliki w rozwiniętych commitach, z wybranym wierszem. */
export class HistoryList {
	private content: HistoryListContent | undefined;
	private readonly list = new RowList<HistoryRow>([{ kind: 'header' }], {
		keyOf,
		canFocus: ({ kind }) => kind !== 'note',
		isDefault: ({ kind }) => kind === 'commit',
	});
	private compared: CommitRange | undefined;
	/** Rozwinięte commity i porównania. Bez wartości pliki dopiero się wczytują. */
	private readonly expanded = new Map<string, RangeChanges | undefined>();
	private isOpen = true;

	constructor(private readonly texts: HistoryListTexts) {}

	/** Widoczne wiersze od góry do dołu. */
	get rows(): readonly HistoryRow[] {
		return this.list.rows;
	}
	/** Dopóki nic nie wybrano, jest to pierwszy commit. */
	get focused(): HistoryRow {
		return this.list.focused;
	}
	get focusedIndex(): number {
		return this.list.focusedIndex;
	}
	/** Sekcja jest rozwinięta. */
	get isExpanded(): boolean {
		return this.isOpen;
	}

	update(content: HistoryListContent | undefined): void {
		this.content = content;
		const { focused, focusedIndex } = this;
		// Zmiany w commitach są stałe, ale po tych, które zniknęły z historii, nie ma czego pamiętać.
		const known = new Set([...(content?.nodes.map(({ commit }) => commit.id) ?? []), ...(this.compared ? [this.comparisonKey!] : [])]);
		for (const key of this.expanded.keys()) {
			if (!known.has(key)) {
				this.expanded.delete(key);
			}
		}
		this.refresh();
		if (focused.kind === 'more') {
			// W tym miejscu jest teraz pierwszy z dopiero co wczytanych commitów.
			this.focus(this.list.nearest(focusedIndex, 1));
		}
	}
	/** Układa wiersze od nowa, np. po zmianie szerokości. */
	refresh(): void {
		this.list.replace(this.buildRows());
	}

	focus(row: HistoryRow | undefined): void {
		this.list.focus(row);
	}
	/** Usuwa commity, bo wczytuje się inna historia. Wybrany będzie znowu pierwszy. */
	clear(): void {
		this.content = undefined;
		this.refresh();
		this.list.forgetFocus();
	}
	/** Zwraca `false`, gdy w tę stronę nie ma już żadnego wiersza. */
	move(delta: number): boolean {
		return this.list.move(delta);
	}
	/** Przechodzi do pierwszego wiersza pod wybranym, który do niego należy. */
	focusFirstChild(): void {
		const child = this.list.nearest(this.focusedIndex + 1, 1);
		if (child?.kind === 'change' || this.focused.kind === 'header') {
			this.focus(child);
		}
	}
	focusParent(): void {
		const { focused } = this,
			before = this.rows.slice(0, this.focusedIndex);
		this.focus(focused.kind === 'change' ? before.findLast(isParent) : before[0]);
	}

	setOpen(isOpen: boolean): void {
		this.isOpen = isOpen;
		if (!isOpen) {
			this.focus(this.rows[0]);
		}
		this.refresh();
	}

	isExpandedRow(row: HistoryRow): boolean {
		return row.kind === 'header' ? this.isOpen : isParent(row) && this.expanded.has(keyOf(row));
	}
	collapse(row: HistoryRow): void {
		this.expanded.delete(keyOf(row));
		this.refresh();
	}
	/** Ostatni wiersz, który należy do podanego. */
	lastChildIndex(row: HistoryRow): number {
		const start = this.rows.findIndex(candidate => keyOf(candidate) === keyOf(row)),
			end = this.rows.findIndex((candidate, i) => i > start && (isParent(candidate) || candidate.kind === 'more'));
		return (end < 0 ? this.rows.length : end) - 1;
	}
	/** Rozwija commit albo porównanie. Pliki poda `setChanges`. */
	expand(row: HistoryRow): void {
		this.expanded.set(keyOf(row), undefined);
		this.refresh();
	}
	/** Wynik jest nieważny, gdy użytkownik zdążył zwinąć wiersz. */
	setChanges(row: HistoryRow, changes: RangeChanges): void {
		if (this.expanded.has(keyOf(row))) {
			this.expanded.set(keyOf(row), changes);
			this.refresh();
		}
	}

	private get comparisonKey(): string | undefined {
		return this.compared && keyOf({ kind: 'comparison', range: this.compared });
	}
	/** Pokazuje porównanie nad commitami, już rozwinięte. Bez wartości je zamyka. */
	setComparison(range: CommitRange | undefined): void {
		if (this.comparisonKey !== undefined) {
			this.expanded.delete(this.comparisonKey);
		}
		this.compared = range;
		if (range) {
			this.isOpen = true;
			this.expanded.set(this.comparisonKey!, undefined);
		}
		this.refresh();
		if (range) {
			this.focus(this.rows.find(({ kind }) => kind === 'comparison'));
		}
	}

	private buildRows(): HistoryRow[] {
		const { content, compared } = this,
			rows: HistoryRow[] = [{ kind: 'header' }];
		if (!this.isOpen || !content) {
			return rows;
		}
		if (compared) {
			const row = { kind: 'comparison', range: compared } as const;
			rows.push(row, ...this.childrenOf(row, NOTHING));
		}
		for (const node of content.nodes) {
			const row = new CommitRow(node, rangeOf(node.commit));
			rows.push(row);
			if (this.isExpandedRow(row)) {
				rows.push(...this.texts.details(node).map(text => note(text, node.passing)), ...this.childrenOf(row, node.passing));
			}
		}
		if (content.note) {
			rows.push(note(content.note.text, NOTHING, content.note.isError));
		}
		return content.hasMore ? [...rows, { kind: 'more' }] : rows;
	}

	private childrenOf(row: CommitRow | (HistoryRow & { kind: 'comparison' }), passing: readonly GraphCell[]): HistoryRow[] {
		const key = keyOf(row),
			changes = this.expanded.get(key);
		if (!this.expanded.has(key)) {
			return [];
		}
		if (!changes) {
			return [note(this.texts.loading, passing)];
		}
		if ('error' in changes) {
			return [note(changes.error, passing, true)];
		}
		return [
			...changes.changes.map(change => ({ kind: 'change', range: row.range, change, passing }) as const),
			...(changes.changes.length ? [] : [note(this.texts.noChanges, passing)]),
			...(changes.isIncomplete ? [note(this.texts.tooManyChanges, passing)] : []),
		];
	}
}

const note = (text: string, passing: readonly GraphCell[] = NOTHING, isError = false): NoteRow => ({
	kind: 'note',
	text,
	passing,
	isError,
});
