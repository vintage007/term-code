import type { GitChannelCommands, GitCommit, GitFileChange } from '../../shared/protocol.js';
import { RowList } from '../workbench/rowList.js';
import type { GraphCell, GraphNode } from './commitGraph.js';
import { shortId } from './messages.js';

/** Two commits whose files can be compared. */
export interface CommitRange {
	/** Without it all files are new, because `modified` is the first commit. */
	readonly original: string | undefined;
	readonly modified: string;
	/** An addition to the name on the tab, e.g. an abbreviated identifier. */
	readonly label: string;
	/** The description above each side of the comparison. */
	readonly sideLabels: readonly [original: string, modified: string];
}

/** The changes that a commit brought in. We compare a merge commit with the branch it was merged into, as in VS Code. */
export const rangeOf = ({ id, parents: [parent] }: GitCommit): CommitRange => ({
	original: parent,
	modified: id,
	label: shortId(id),
	sideLabels: [parent === undefined ? '' : shortId(parent), shortId(id)],
});

/** A commit on the list. A class, because a menu command recognizes by it what it concerns. */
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
/** A commit message, a loading state or an error. It cannot be selected. */
interface NoteRow {
	readonly kind: 'note';
	readonly text: string;
	readonly passing: readonly GraphCell[];
	readonly isError: boolean;
}
export type HistoryRow =
	| { readonly kind: 'header' }
	/** A comparison that the user asked for. */
	| { readonly kind: 'comparison'; readonly range: CommitRange }
	| CommitRow
	| NoteRow
	| { readonly kind: 'change'; readonly range: CommitRange; readonly change: GitFileChange; readonly passing: readonly GraphCell[] }
	/** Loads older commits. */
	| { readonly kind: 'more' };

/** The files changed between commits, or the reason why there are none. */
export type RangeChanges = GitChannelCommands['compare']['result'] | { readonly error: string };

const keyOfRange = ({ original = '', modified }: CommitRange): string => `${original}..${modified}`;
/** The same change also has one tab with the comparison. */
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
	/** The message below an expanded commit, already divided into lines. */
	details(node: GraphNode): readonly string[];
	readonly loading: string;
	readonly noChanges: string;
	readonly tooManyChanges: string;
}
export interface HistoryListContent {
	readonly nodes: readonly GraphNode[];
	/** Instead of commits, e.g. when there are none yet. */
	readonly note: { readonly text: string; readonly isError: boolean } | undefined;
	readonly hasMore: boolean;
}
const NOTHING: readonly GraphCell[] = [];

/** The "Graph" section: the header, the commits and the files in expanded commits, with a selected line. */
export class HistoryList {
	private content: HistoryListContent | undefined;
	private readonly list = new RowList<HistoryRow>([{ kind: 'header' }], {
		keyOf,
		canFocus: ({ kind }) => kind !== 'note',
		isDefault: ({ kind }) => kind === 'commit',
	});
	private compared: CommitRange | undefined;
	/** Expanded commits and comparisons. Without a value the files are still loading. */
	private readonly expanded = new Map<string, RangeChanges | undefined>();
	private isOpen = true;

	constructor(private readonly texts: HistoryListTexts) {}

	/** The visible lines from top to bottom. */
	get rows(): readonly HistoryRow[] {
		return this.list.rows;
	}
	/** Until something is selected, it is the first commit. */
	get focused(): HistoryRow {
		return this.list.focused;
	}
	get focusedIndex(): number {
		return this.list.focusedIndex;
	}
	/** The section is expanded. */
	get isExpanded(): boolean {
		return this.isOpen;
	}

	update(content: HistoryListContent | undefined): void {
		this.content = content;
		const { focused, focusedIndex } = this;
		// Changes in commits are fixed, but there is no point in remembering those that disappeared from the history.
		const known = new Set([...(content?.nodes.map(({ commit }) => commit.id) ?? []), ...(this.compared ? [this.comparisonKey!] : [])]);
		for (const key of this.expanded.keys()) {
			if (!known.has(key)) {
				this.expanded.delete(key);
			}
		}
		this.refresh();
		if (focused.kind === 'more') {
			// The first of the just loaded commits is now at this place.
			this.focus(this.list.nearest(focusedIndex, 1));
		}
	}
	/** Lays out the lines anew, e.g. after a width change. */
	refresh(): void {
		this.list.replace(this.buildRows());
	}

	focus(row: HistoryRow | undefined): void {
		this.list.focus(row);
	}
	/** Removes the commits, because a different history is loading. The first one will be selected again. */
	clear(): void {
		this.content = undefined;
		this.refresh();
		this.list.forgetFocus();
	}
	/** Returns `false` when there is no further line in this direction. */
	move(delta: number): boolean {
		return this.list.move(delta);
	}
	/** Goes to the first line below the selected one that belongs to it. */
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
	/** The last line that belongs to the given one. */
	lastChildIndex(row: HistoryRow): number {
		const start = this.rows.findIndex(candidate => keyOf(candidate) === keyOf(row)),
			end = this.rows.findIndex((candidate, i) => i > start && (isParent(candidate) || candidate.kind === 'more'));
		return (end < 0 ? this.rows.length : end) - 1;
	}
	/** Expands a commit or a comparison. `setChanges` will provide the files. */
	expand(row: HistoryRow): void {
		this.expanded.set(keyOf(row), undefined);
		this.refresh();
	}
	/** The result is void when the user has already collapsed the line. */
	setChanges(row: HistoryRow, changes: RangeChanges): void {
		if (this.expanded.has(keyOf(row))) {
			this.expanded.set(keyOf(row), changes);
			this.refresh();
		}
	}

	private get comparisonKey(): string | undefined {
		return this.compared && keyOf({ kind: 'comparison', range: this.compared });
	}
	/** Shows a comparison above the commits, already expanded. Without a value closes it. */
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
