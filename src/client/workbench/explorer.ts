import { Disposable, DisposableStore, Emitter, type IDisposable, type URI } from '../../upstream/editor.js';
import type { NameEdit } from '../files/nameEdit.js';
import { ListViewport, type ListView } from './list.js';
import { evaluateExcludeTreeEntry, type parseExcludeExpression } from '../../upstream/settings.js';
import {
	compareFileNames,
	FileChangeType,
	FileOperationError,
	FileOperationResult,
	type FileChangesEvent,
	type IFileService,
} from '../../upstream/remote.js';

/** Rules that say what the tree does not show. */
export type ExplorerExcludes = ReturnType<typeof parseExcludeExpression>;

export interface ExplorerItem {
	readonly uri: URI;
	readonly name: string;
	/** Also a link to a folder. */
	readonly isDirectory: boolean;
	readonly isSymbolicLink: boolean;
	readonly depth: number;
	readonly parent: ExplorerItem | undefined;
	children: ExplorerItem[] | undefined;
	isExpanded: boolean;
	/** An excluded folder that is visible only because it may contain an exception to the exclusions. */
	leadsToException: boolean;
}

/** The file tree. It loads and watches the contents of a folder only after it is expanded. */
export class Explorer extends Disposable implements ListView {
	readonly root: ExplorerItem;
	private readonly watchers = new Map<ExplorerItem, IDisposable>();
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private focusedItem: ExplorerItem | undefined;
	private nameEdit: NameEdit | undefined;
	/** The window sets it, because it knows the height of the list. */
	pageSize = 1;
	readonly viewport = new ListViewport();

	constructor(
		folder: URI,
		private readonly files: IFileService,
		private excludes: ExplorerExcludes,
		private readonly reportError: (error: Error) => void,
	) {
		super();
		this.root = {
			uri: folder,
			name: folder.path.slice(folder.path.lastIndexOf('/') + 1) || '/',
			isDirectory: true,
			isSymbolicLink: false,
			depth: -1,
			parent: undefined,
			children: undefined,
			isExpanded: false,
			leadsToException: false,
		};
		this._register(files.onDidFilesChange(event => void this.refresh(event)));
		this._register({ dispose: () => this.nameEdit?.dispose() });
		const watchers = this._register(new DisposableStore());
		watchers.add({
			dispose: () => {
				for (const watcher of this.watchers.values()) {
					watcher.dispose();
				}
			},
		});
	}

	/** The visible items from top to bottom, together with the place for a new one. */
	get items(): ExplorerItem[] {
		const added = this.nameEdit?.isNew ? this.nameEdit.item : undefined;
		const collect = (item: ExplorerItem): ExplorerItem[] =>
			item.isExpanded
				? (added?.parent === item ? withPlaceholder(item.children ?? [], added) : (item.children ?? [])).flatMap(child => [
						child,
						...collect(child),
					])
				: [];
		return collect(this.root);
	}

	/** The selected item or the whole folder, i.e. `root`. */
	get focused(): ExplorerItem | undefined {
		return this.focusedItem ?? this.items[0];
	}

	/** The field with the name of a new or changed item. */
	get edit(): NameEdit | undefined {
		return this.nameEdit;
	}
	set edit(edit: NameEdit | undefined) {
		this.nameEdit?.dispose();
		this.nameEdit = edit;
		this.viewport.follow();
		edit?.input.editor.onDidChange(() => this.didChange.fire());
		this.didChange.fire();
	}

	focus(item: ExplorerItem | undefined): void {
		if (item) {
			this.focusedItem = item;
			this.viewport.follow();
			this.didChange.fire();
		}
	}

	scroll(lines: number): void {
		this.viewport.scroll(lines);
		this.didChange.fire();
	}

	/**
	 * Reveals the next line when the dragged item is over the outermost visible one. Returns `false` when there is nothing to reveal.
	 */
	scrollAtEdge(item: ExplorerItem): boolean {
		const { items } = this,
			index = items.indexOf(item),
			first = this.viewport.firstVisible,
			last = Math.min(items.length, first + this.pageSize) - 1;
		if (index === first && first > 0) {
			this.scroll(-1);
		} else if (index === last && last < items.length - 1) {
			this.scroll(1);
		} else {
			return false;
		}
		return true;
	}

	move(delta: number): void {
		const items = this.items,
			index = items.indexOf(this.focused!);
		// Above the first item is the folder name. It can be selected to create a file in it.
		if (delta === -1 && index <= 0) {
			this.focus(this.root);
		} else {
			this.focus(items[Math.min(items.length - 1, Math.max(0, index + delta))]);
		}
	}

	async expand(item: ExplorerItem): Promise<void> {
		if (!item.isDirectory || item.isExpanded) {
			return;
		}
		item.isExpanded = true;
		this.watchers.set(item, this.files.watch(item.uri, { recursive: false, excludes: [] }));
		await this.load(item);
	}

	collapse(item: ExplorerItem): void {
		if (!item.isExpanded) {
			return;
		}
		for (const child of item.children ?? []) {
			this.collapse(child);
		}
		item.isExpanded = false;
		this.watchers.get(item)?.dispose();
		this.watchers.delete(item);
		this.didChange.fire();
	}

	/** The left arrow: collapses a folder or goes to its parent. */
	collapseOrFocusParent(): void {
		const item = this.focused;
		if (item === this.root) {
			return;
		}
		if (item?.isExpanded) {
			this.collapse(item);
		} else if (item?.parent && item.parent !== this.root) {
			this.focus(item.parent);
		}
	}

	/** The right arrow: expands a folder or goes to its first element. */
	async expandOrFocusChild(): Promise<void> {
		const item = this.focused;
		if (item?.isExpanded) {
			this.focus(item.children?.[0]);
		} else if (item) {
			await this.expand(item);
		}
	}

	contains(uri: URI): boolean {
		return isInFolder(uri, this.root.uri);
	}

	/** Expands the folders leading to a file and selects it. There is no result when the Explorer does not show it. */
	async reveal(uri: URI): Promise<ExplorerItem | undefined> {
		if (!this.contains(uri)) {
			return undefined;
		}
		let item: ExplorerItem = this.root;
		for (const name of uri.path.slice(folderPrefix(this.root.uri).length).split('/')) {
			const find = (): ExplorerItem | undefined => item.children?.find(child => child.name === name),
				wasExpanded = item.isExpanded;
			await this.expand(item);
			if (wasExpanded && !find()) {
				// The file may have been created a moment ago, and the event from disk has not arrived yet.
				await this.load(item);
			}
			const child = find();
			if (!child) {
				return undefined;
			}
			item = child;
		}
		this.focus(item);
		return item;
	}

	/** Loads the contents of an expanded folder, without waiting for an event from disk. */
	async load(item: ExplorerItem): Promise<void> {
		try {
			const { children = [] } = await this.files.resolve(item.uri);
			const names = new Set(children.map(({ name }) => name)),
				folder = item === this.root ? '' : `${item.uri.path.slice(folderPrefix(this.root.uri).length)}/`;
			const evaluate = ({ name, isDirectory }: Pick<ExplorerItem, 'name' | 'isDirectory'>): ReturnType<typeof evaluateExcludeTreeEntry> =>
				evaluateExcludeTreeEntry(this.excludes, {
					path: folder + name,
					basename: name,
					isDirectory,
					isParentExcluded: item.leadsToException,
					hasSibling: sibling => names.has(sibling),
				});
			const known = new Map(item.children?.map(child => [child.name, child]));
			item.children = children
				.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || compareFileNames(a.name, b.name))
				.flatMap(({ resource, name, isDirectory, isSymbolicLink }) => {
					const { isExcluded, isVisited } = evaluate({ name, isDirectory });
					if (!isVisited) {
						return [];
					}
					const existing = known.get(name),
						isSame = existing?.isDirectory === isDirectory && existing.isSymbolicLink === isSymbolicLink,
						child = isSame ? existing : createItem({ uri: resource, name, isDirectory, isSymbolicLink, parent: item });
					child.leadsToException = isExcluded;
					if (isSame) {
						known.delete(name);
					}
					return [child];
				});
			for (const removed of known.values()) {
				this.forget(removed, item);
			}
		} catch (error) {
			this.collapse(item);
			const isGone = error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND;
			// A deleted folder disappears from the tree by itself, when its parent is loaded.
			if (!isGone || item === this.root) {
				this.reportError(error);
			}
		}
		this.didChange.fire();
	}

	/** After a settings change. Folders are in the order of expanding, so parents come before their subfolders. */
	async setExcludes(excludes: ExplorerExcludes): Promise<void> {
		this.excludes = excludes;
		for (const item of [...this.watchers.keys()]) {
			if (item.isExpanded) {
				await this.load(item);
			}
		}
	}

	private forget(removed: ExplorerItem, parent: ExplorerItem): void {
		this.collapse(removed);
		if (isWithin(this.nameEdit?.item, removed)) {
			this.edit = undefined;
		}
		if (isWithin(this.focusedItem, removed)) {
			this.focusedItem = parent === this.root ? parent.children?.[0] : parent;
		}
	}

	private async refresh(event: FileChangesEvent): Promise<void> {
		const changed = [...this.watchers.keys()].filter(item => event.affects(item.uri, FileChangeType.ADDED, FileChangeType.DELETED));
		await Promise.all(changed.map(item => this.load(item)));
	}
}

type NewItem = Pick<ExplorerItem, 'uri' | 'name' | 'isDirectory' | 'isSymbolicLink'> & { readonly parent: ExplorerItem };

export const createItem = (item: NewItem): ExplorerItem => ({
	...item,
	depth: item.parent.depth + 1,
	children: undefined,
	isExpanded: false,
	leadsToException: false,
});

const folderPrefix = ({ path }: URI): string => path.replace(/\/?$/, '/');

/** The address of a file that is in the folder, at any level. */
export const isInFolder = (uri: URI, folder: URI): boolean => uri.scheme === folder.scheme && uri.path.startsWith(folderPrefix(folder));

/** The same item or one inside it at any level. */
export function isWithin(item: ExplorerItem | undefined, ancestor: ExplorerItem): boolean {
	for (let current = item; current; current = current.parent) {
		if (current === ancestor) {
			return true;
		}
	}
	return false;
}

/** The folder that an item concerns: the folder itself, and for a file the one that contains it. */
export const folderOf = (item: ExplorerItem): ExplorerItem => (item.isDirectory ? item : item.parent!);

/** A new item goes first among its kind: a folder at the start, a file after the folders. */
function withPlaceholder(children: readonly ExplorerItem[], added: ExplorerItem): ExplorerItem[] {
	const folders = added.isDirectory ? 0 : children.filter(child => child.isDirectory).length;
	return [...children.slice(0, folders), added, ...children.slice(folders)];
}
