import { URI } from '../../upstream/editor.js';
import type { IFileService } from '../../upstream/remote.js';
import type { TextDocument } from '../editor/document.js';
import type { EditorServices } from '../editor/services.js';
import type { InputEvent } from '../terminal/input.js';
import { createItem, type Explorer, type ExplorerItem } from '../workbench/explorer.js';
import { cleanFileName } from './fileNames.js';
import { NameEdit } from './nameEdit.js';

export interface FileOperationsHost {
	readonly files: IFileService;
	/** Drzewo plików, o ile jest otwarty katalog. */
	explorer(): Explorer | undefined;
	hasExplorerFocus(): boolean;
	/** Pokazuje eksplorator i przenosi do niego fokus. */
	focusExplorer(): void;
	/** Plik na aktywnej karcie. */
	activeFile(): URI | undefined;
	/** Otwarte pliki: podany albo leżące w podanym katalogu. */
	documentsIn(resource: URI): readonly TextDocument[];
	openFile(file: URI): Promise<unknown>;
	openUntitled(): void;
	/** Karty przeniesionych plików mają pokazywać nowe położenie, a usuniętych zniknąć. */
	didMove(source: URI, target: URI): Promise<void>;
	didDelete(resource: URI): void;
	/** Klawisze naciśnięte przed końcem zmiany poczekają na jej wynik. */
	navigate<T>(change: Promise<T>): Promise<T>;
	ask(message: string, detail: string, buttons: readonly string[]): Promise<string | undefined>;
	showStatus(message: string): void;
	reportError(message: string): void;
}

const DELETE = 'Delete';

/** Tworzenie, zmiana nazwy i usuwanie plików w drzewie. Odpowiada `fileActions.ts` z VS Code, który działa tylko w przeglądarce. */
export class FileOperations {
	constructor(
		private readonly services: EditorServices,
		private readonly host: FileOperationsHost,
	) {}

	/** Pyta o nazwę w drzewie, w zaznaczonym katalogu albo obok zaznaczonego pliku. */
	async create(isDirectory: boolean): Promise<void> {
		const explorer = this.host.explorer();
		if (!explorer) {
			if (isDirectory) {
				this.host.reportError('Open a folder first.');
			} else {
				this.host.openUntitled();
			}
			return;
		}
		const selected = await this.selectedItem(explorer),
			folder = (selected?.isDirectory ? selected : selected?.parent) ?? explorer.root;
		this.host.focusExplorer();
		await explorer.expand(folder);
		const item = createItem({ uri: folder.uri, name: '', isDirectory, isSymbolicLink: false, parent: folder });
		this.startEdit(explorer, item, true, name => this.createNamed(explorer, folder, name, isDirectory));
	}

	async rename(): Promise<void> {
		const explorer = this.host.explorer(),
			item = explorer && (await this.selectedItem(explorer));
		if (explorer && this.canChange(item)) {
			this.host.focusExplorer();
			this.startEdit(explorer, item, false, name => this.move(explorer, item, name));
		}
	}

	async delete(): Promise<void> {
		const explorer = this.host.explorer();
		// Bez czekania, żeby pytanie zasłoniło listę przed następnym klawiszem.
		const item = this.host.hasExplorerFocus() ? explorer?.focused : explorer && (await this.host.navigate(this.selectedItem(explorer)));
		if (!explorer || !this.canChange(item)) {
			return;
		}
		const unsaved = this.host.documentsIn(item.uri).filter(document => document.isDirty).length;
		const answer = await this.host.ask(
			unsaved ? unsavedQuestion(item, unsaved) : deleteQuestion(item),
			unsaved ? "Your changes will be lost if you don't save them." : 'This action is irreversible!',
			[DELETE, 'Cancel'],
		);
		if (answer === DELETE) {
			await this.host.navigate(this.deleteItem(explorer, item));
		}
	}

	/** Enter zatwierdza nazwę, a Escape z niej rezygnuje. Tab nie ma dokąd przejść. Pozostałe klawisze edytują pole. */
	handleInput(event: InputEvent): boolean {
		const explorer = this.host.explorer(),
			edit = explorer?.edit;
		if (!edit || event.type !== 'key' || event.ctrl || event.alt || event.shift) {
			return false;
		}
		if (event.key === 'escape') {
			this.cancelEdit();
			return true;
		}
		if (event.key !== 'enter') {
			return event.key === 'tab';
		}
		const { problem, item } = edit,
			name = edit.input.value;
		if (problem?.isError) {
			edit.showProblem();
			return true;
		}
		explorer.edit = undefined;
		if (edit.isNew || name !== item.name) {
			void this.host.navigate(edit.apply(name)).catch(error => this.host.reportError(error.message));
		}
		return true;
	}

	cancelEdit(): void {
		const explorer = this.host.explorer();
		if (explorer?.edit) {
			explorer.edit = undefined;
		}
	}

	/** Pozycja, której dotyczą polecenia: zaznaczona w eksploratorze, a poza nim aktywny plik. */
	private async selectedItem(explorer: Explorer): Promise<ExplorerItem | undefined> {
		const file = this.host.activeFile();
		return this.host.hasExplorerFocus() || !file ? explorer.focused : explorer.reveal(file);
	}

	/** Otwartego katalogu nie można zmienić z jego wnętrza. */
	private canChange(item: ExplorerItem | undefined): item is ExplorerItem {
		if (!item) {
			// Np. aktywny plik z katalogu `.git`, którego drzewo nie pokazuje.
			this.host.reportError('Select a file or folder in the explorer first.');
		}
		return item?.parent !== undefined;
	}

	private startEdit(explorer: Explorer, item: ExplorerItem, isNew: boolean, apply: (name: string) => Promise<void>): void {
		const isTaken = (name: string): boolean => item.parent?.children?.some(child => child.name === name) ?? false;
		explorer.edit = new NameEdit(this.services, item, isNew, isTaken, apply);
	}

	private async createNamed(explorer: Explorer, folder: ExplorerItem, typed: string, isDirectory: boolean): Promise<void> {
		const name = cleanFileName(typed),
			resource = URI.joinPath(folder.uri, name);
		try {
			if (isDirectory || typed.endsWith('/')) {
				await this.host.files.createFolder(resource);
				await explorer.reveal(resource);
			} else {
				await this.host.files.createFile(resource);
				await explorer.reveal(resource);
				await this.host.openFile(resource);
			}
		} catch (error) {
			this.host.reportError(`Unable to create '${name}': ${error.message}`);
		}
	}

	private async move(explorer: Explorer, item: ExplorerItem, typed: string): Promise<void> {
		const target = URI.joinPath(item.parent!.uri, cleanFileName(typed)),
			{ isExpanded } = item;
		try {
			// Trwający zapis utworzyłby plik pod starą nazwą.
			await Promise.all(this.host.documentsIn(item.uri).map(document => document.whenSaved()));
			await this.host.files.move(item.uri, target);
		} catch (error) {
			this.host.reportError(`Unable to rename '${item.name}': ${error.message}`);
			return;
		}
		await this.host.didMove(item.uri, target);
		await explorer.load(item.parent!);
		const moved = await explorer.reveal(target);
		if (moved && isExpanded) {
			await explorer.expand(moved);
		}
	}

	private async deleteItem(explorer: Explorer, item: ExplorerItem): Promise<void> {
		const index = explorer.items.indexOf(item);
		this.host.showStatus(`Deleting '${item.name}'...`);
		try {
			await this.host.files.del(item.uri, { recursive: true, useTrash: false });
			this.host.didDelete(item.uri);
		} catch (error) {
			this.host.reportError(`Unable to delete '${item.name}': ${error.message}`);
		}
		this.host.showStatus('');
		// Także po błędzie, bo część zawartości katalogu mogła już zniknąć.
		await explorer.load(item.parent!);
		const { items } = explorer;
		if (!items.includes(item)) {
			explorer.focus(items[Math.min(index, items.length - 1)] ?? explorer.root);
		}
	}
}

function deleteQuestion({ name, isDirectory, isSymbolicLink }: ExplorerItem): string {
	// Usunięcie dowiązania nie rusza katalogu, na który wskazuje.
	const contents = isDirectory && !isSymbolicLink ? ' and its contents' : '';
	return `Are you sure you want to permanently delete '${name}'${contents}?`;
}

function unsavedQuestion({ name, isDirectory }: ExplorerItem, count: number): string {
	if (!isDirectory) {
		return `You are deleting ${name} with unsaved changes. Do you want to continue?`;
	}
	return `You are deleting a folder ${name} with unsaved changes in ${count === 1 ? '1 file' : `${count} files`}. Do you want to continue?`;
}
