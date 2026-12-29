import { EXCLUDED_NAMES } from '../../shared/exclude.js';
import { Disposable, DisposableStore, Emitter, type IDisposable, type URI } from '../../upstream/editor.js';
import type { NameEdit } from '../files/nameEdit.js';
import { ListViewport, type ListView } from './list.js';
import { compareFileNames, FileChangeType, type FileChangesEvent, type IFileService } from '../../upstream/remote.js';

const EXCLUDED = new Set(EXCLUDED_NAMES);

export interface ExplorerItem {
	readonly uri: URI;
	readonly name: string;
	/** Także dowiązanie do katalogu. */
	readonly isDirectory: boolean;
	readonly isSymbolicLink: boolean;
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
	private nameEdit: NameEdit | undefined;
	/** Ustawia okno, gdy zna wysokość listy. */
	pageSize = 1;
	readonly viewport = new ListViewport();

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
			isSymbolicLink: false,
			depth: -1,
			parent: undefined,
			children: undefined,
			isExpanded: false,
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

	/** Widoczne pozycje od góry do dołu, razem z miejscem na nową. */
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

	/** Zaznaczona pozycja albo cały katalog, czyli `root`. */
	get focused(): ExplorerItem | undefined {
		return this.focusedItem ?? this.items[0];
	}

	/** Pole z nazwą nowej albo zmienianej pozycji. */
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
	 * Odsłania następny wiersz, gdy przeciągana pozycja jest nad skrajnym widocznym. Zwraca `false`, gdy nie ma czego
	 * odsłonić.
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
		// Nad pierwszą pozycją jest nazwa katalogu. Można ją wybrać, żeby utworzyć w nim plik.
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

	/** Strzałka w lewo: zwija katalog albo przechodzi do nadrzędnego. */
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

	/** Strzałka w prawo: rozwija katalog albo przechodzi do pierwszego elementu. */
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

	/** Rozwija katalogi prowadzące do pliku i go zaznacza. Nie ma wyniku, gdy eksplorator go nie pokazuje. */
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
				// Plik mógł powstać przed chwilą, a zdarzenie z dysku jeszcze nie przyszło.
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

	/** Wczytuje zawartość rozwiniętego katalogu, bez czekania na zdarzenie z dysku. */
	async load(item: ExplorerItem): Promise<void> {
		try {
			const { children = [] } = await this.files.resolve(item.uri);
			const known = new Map(item.children?.map(child => [child.name, child]));
			item.children = children
				.filter(child => !EXCLUDED.has(child.name))
				.sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || compareFileNames(a.name, b.name))
				.map(({ resource, name, isDirectory, isSymbolicLink }) => {
					const existing = known.get(name);
					if (existing?.isDirectory === isDirectory && existing.isSymbolicLink === isSymbolicLink) {
						known.delete(name);
						return existing;
					}
					return createItem({ uri: resource, name, isDirectory, isSymbolicLink, parent: item });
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
});

const folderPrefix = ({ path }: URI): string => path.replace(/\/?$/, '/');

/** Adres pliku, który leży w katalogu, na dowolnym poziomie. */
export const isInFolder = (uri: URI, folder: URI): boolean => uri.scheme === folder.scheme && uri.path.startsWith(folderPrefix(folder));

/** Ta sama pozycja albo leżąca w niej na dowolnym poziomie. */
export function isWithin(item: ExplorerItem | undefined, ancestor: ExplorerItem): boolean {
	for (let current = item; current; current = current.parent) {
		if (current === ancestor) {
			return true;
		}
	}
	return false;
}

/** Katalog, którego dotyczy pozycja: on sam, a przy pliku ten, w którym leży. */
export const folderOf = (item: ExplorerItem): ExplorerItem => (item.isDirectory ? item : item.parent!);

/** Nowa pozycja stoi pierwsza wśród swoich: katalog na początku, plik za katalogami. */
function withPlaceholder(children: readonly ExplorerItem[], added: ExplorerItem): ExplorerItem[] {
	const folders = added.isDirectory ? 0 : children.filter(child => child.isDirectory).length;
	return [...children.slice(0, folders), added, ...children.slice(folders)];
}
