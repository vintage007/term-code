import type { GitChange, GitChangeGroup, GitFileChange } from '../../shared/protocol.js';
import { comparePaths } from '../../upstream/textSearch.js';

export interface ChangeGroup {
	readonly group: GitChangeGroup;
	readonly label: string;
	readonly changes: readonly GitChange[];
}
/** A line of the list: a group header or a changed file. */
export type ChangeItem = ChangeGroup | GitChange;

export const isGroup = (item: ChangeItem | GitFileChange | undefined): item is ChangeGroup => item !== undefined && 'changes' in item;

/** Names and order of the groups from VS Code. */
const GROUPS: readonly Pick<ChangeGroup, 'group' | 'label'>[] = [
	{ group: 'merge', label: 'Merge Changes' },
	{ group: 'index', label: 'Staged Changes' },
	{ group: 'workingTree', label: 'Changes' },
];

const keyOf = (item: ChangeItem): string => (isGroup(item) ? item.group : `${item.group}:${item.path}`);

/** The changes in the repository divided into groups, with a selected line. */
export class ChangeList {
	private groups: readonly ChangeGroup[] = [];
	private readonly collapsed = new Set<GitChangeGroup>();
	private visible: readonly ChangeItem[] = [];
	private focusedKey: string | undefined;

	/** The visible lines from top to bottom. */
	get items(): readonly ChangeItem[] {
		return this.visible;
	}
	/** Until something is selected, it is the first file. */
	get focused(): ChangeItem | undefined {
		return this.visible.find(item => keyOf(item) === this.focusedKey) ?? this.visible.find(item => !isGroup(item)) ?? this.visible[0];
	}

	isExpanded({ group }: ChangeGroup): boolean {
		return !this.collapsed.has(group);
	}

	/** An empty group disappears. The same file stays selected, or a neighboring one if it no longer exists. */
	update(changes: readonly GitChange[]): void {
		this.groups = GROUPS.map(({ group, label }) => ({
			group,
			label,
			changes: changes.filter(change => change.group === group).sort((a, b) => comparePaths(a.path, b.path)),
		})).filter(group => group.changes.length);
		this.refresh();
	}

	focus(item: ChangeItem | undefined): void {
		this.focusedKey = item && keyOf(item);
	}

	/** Returns `false` when there is no further line in this direction. */
	move(delta: number): boolean {
		const { items, focused } = this,
			index = focused ? items.indexOf(focused) : -1,
			next = Math.min(items.length - 1, Math.max(0, index + delta));
		this.focus(items[next]);
		return next !== index;
	}

	setExpanded(group: ChangeGroup, isExpanded: boolean): void {
		if (isExpanded) {
			this.collapsed.delete(group.group);
		} else {
			this.collapsed.add(group.group);
		}
		this.refresh();
	}

	collapseOrFocusParent(): void {
		const { focused } = this;
		if (isGroup(focused)) {
			this.setExpanded(focused, false);
		} else if (focused) {
			this.focus(this.groups.find(({ group }) => group === focused.group));
		}
	}

	expandOrFocusChild(): void {
		const { focused } = this;
		if (!isGroup(focused)) {
			return;
		}
		if (this.isExpanded(focused)) {
			this.focus(focused.changes[0]);
		} else {
			this.setExpanded(focused, true);
		}
	}

	private refresh(): void {
		const before = this.visible;
		// The selected file may also be one that nobody pointed to, because it was first on the list.
		this.focus(this.focused);
		const index = before.findIndex(item => keyOf(item) === this.focusedKey);
		this.visible = this.groups.flatMap((group): ChangeItem[] => (this.isExpanded(group) ? [group, ...group.changes] : [group]));
		const keys = new Set(this.visible.map(keyOf));
		if (index < 0 || keys.has(this.focusedKey!)) {
			return;
		}
		// This way pressing the same key repeatedly stages successive files.
		const isNeighbour = (item: ChangeItem): boolean => item.group === before[index]!.group && keys.has(keyOf(item));
		const next =
			before.slice(index + 1).find(isNeighbour) ??
			before.slice(0, index).findLast(isNeighbour) ??
			this.visible[Math.min(index, this.visible.length - 1)];
		this.focus(next);
	}
}
