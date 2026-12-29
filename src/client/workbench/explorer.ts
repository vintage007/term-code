import { EXCLUDED_NAMES } from '../../shared/exclude.js';
import { Disposable, DisposableStore, Emitter, type IDisposable, type URI } from '../../upstream/editor.js';
import type { ListView } from './list.js';
import { compareFileNames, FileChangeType, type FileChangesEvent, type IFileService } from '../../upstream/remote.js';

const EXCLUDED = new Set(EXCLUDED_NAMES);

export interface ExplorerItem {
	readonly uri: URI;
	readonly name: string;
	readonly isDirectory: boolean;
	readonly depth: number;
	readonly parent: ExplorerItem | undefined;
	children: ExplorerItem[] | undefined;
	isExpanded: boolean;
}

/** Drzewo plików. Zawartość katalogu wczytuje i obserwuje dopiero po rozwinięciu. */
export class Explorer extends Disposable implements ListView {
	readonly root: ExplorerItem;
	private readonly watchers = new Map<ExplorerItem, IDisposable>();
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private focusedItem: ExplorerItem | undefined;
	/** Ustawia okno, gdy zna wysokość listy. */
	pageSize = 1;

	constructor(
		folder: URI,
		private readonly files: IFileService,
		private readonly reportError: (error: Error) => void,
	) {
		super();
		this.root = {
			uri: folder,
			name: folder.path.slice(folder.path.lastIndexOf('/') + 1) || '/',
			isDirectory: true,
			depth: -1,
			parent: undefined,
			children: undefined,
			isExpanded: false,
		};
		this._register(files.onDidFilesChange(event => void this.refresh(event)));
		const watchers = this._register(new DisposableStore());
		watchers.add({
			dispose: () => {
				for (const watcher of this.watchers.values()) {
					watcher.dispose();
				}
			},
		});
	}

	/** Widoczne pozycje od góry do dołu. */
	get items(): ExplorerItem[] {
		const collect = (item: ExplorerItem): ExplorerItem[] =>
			item.isExpanded ? (item.children ?? []).flatMap(child => [child, ...collect(child)]) : [];
		return collect(this.root);
	}

	get focused(): ExplorerItem | undefined {
		return this.focusedItem ?? this.items[0];
	}

	focus(item: ExplorerItem | undefined): void {
		if (item) {
			this.focusedItem = item;
			this.didChange.fire();
		}
	}

	move(delta: number): void {
		const items = this.items,
			index = items.indexOf(this.focused!);
		this.focus(items[Math.min(items.length - 1, Math.max(0, index + delta))]);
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

	/** Strzałka w lewo: zwija katalog albo przechodzi do nadrzędnego. */
	collapseOrFocusParent(): void {
		const item = this.focused;
		if (item?.isExpanded) {
			this.collapse(item);
		} else if (item?.parent && item.parent !== this.root) {
			this.focus(item.parent);
		}
	}

	/** Strzałka w prawo: rozwija katalog albo przechodzi do pierwszego elementu. */
	async expandOrFocusChild(): Promise<void> {
		const item = this.focused;
		if (item?.isExpanded) {
			this.focus(item.children?.[0]);
		} else if (item) {
			await this.expand(item);
		}
	}

	/** Rozwija katalogi prowadzące do pliku i go zaznacza. */
	async reveal(uri: URI): Promise<void> {
		const prefix = this.root.uri.path.replace(/\/?$/, '/');
		if (!uri.path.startsWith(prefix)) {
			return;
		}
		let item: ExplorerItem | undefined = this.root;
		for (const name of uri.path.slice(prefix.length).split('/')) {
			await this.expand(item);
			item = item.children?.find(child => child.name === name);
			if (!item) {
				return;
			}
		}
		this.focus(item);
	}

	private async load(item: ExplorerItem): Promise<void> {
		try {
			const { children = [] } = await this.files.resolve(item.uri);
			const known = new Map(item.children?.map(child => [child.name, child]));
			item.children = children
				.filter(child => !EXCLUDED.has(child.name))
				.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || compareFileNames(a.name, b.name))
				.map(({ resource, name, isDirectory }) => {
					const existing = known.get(name);
					if (existing?.isDirectory === isDirectory) {
						known.delete(name);
						return existing;
					}
					return { uri: resource, name, isDirectory, depth: item.depth + 1, parent: item, children: undefined, isExpanded: false };
				});
			for (const removed of known.values()) {
				this.forget(removed, item);
			}
		} catch (error) {
			item.isExpanded = false;
			this.reportError(error);
		}
		this.didChange.fire();
	}

	private forget(removed: ExplorerItem, parent: ExplorerItem): void {
		this.collapse(removed);
		for (let item = this.focusedItem; item; item = item.parent) {
			if (item === removed) {
				this.focusedItem = parent === this.root ? parent.children?.[0] : parent;
				break;
			}
		}
	}

	private async refresh(event: FileChangesEvent): Promise<void> {
		const changed = [...this.watchers.keys()].filter(item => event.affects(item.uri, FileChangeType.ADDED, FileChangeType.DELETED));
		await Promise.all(changed.map(item => this.load(item)));
	}
}
