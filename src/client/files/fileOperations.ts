import { URI } from '../../upstream/editor.js';
import type { EditorServices } from '../editor/services.js';
import type { InputEvent } from '../terminal/input.js';
import { createItem, folderOf, isInFolder, type Explorer, type ExplorerItem } from '../workbench/explorer.js';
import { FileMover, isMoveConflict, type FileMoverHost } from './fileMover.js';
import { cleanFileName, nextCopyName } from './fileNames.js';
import { NameEdit } from './nameEdit.js';

export interface FileOperationsHost extends FileMoverHost {
	/** Drzewo plików, o ile jest otwarty katalog. */
	explorer(): Explorer | undefined;
	hasExplorerFocus(): boolean;
	/** Pokazuje eksplorator i przenosi do niego fokus. */
	focusExplorer(): void;
	/** Plik na aktywnej karcie. */
	activeFile(): URI | undefined;
	openFile(file: URI): Promise<unknown>;
	openUntitled(): void;
	/** Czy pytać przed przeniesieniem przeciągniętej pozycji. */
	confirmsDrop(): boolean;
	/** Zapamiętuje, żeby więcej o to nie pytać. */
	stopConfirmingDrop(): Promise<void>;
	/** Klawisze naciśnięte przed końcem zmiany poczekają na jej wynik. */
	navigate<T>(change: Promise<T>): Promise<T>;
	ask(message: string, detail: string, buttons: readonly string[]): Promise<string | undefined>;
	showStatus(message: string): void;
	reportError(message: string): void;
}

const DELETE = 'Delete',
	MOVE = 'Move',
	MOVE_ALWAYS = "Move, Don't Ask Again",
	MERGE = 'Merge',
	REPLACE = 'Replace',
	CANCEL = 'Cancel';
const IRREVERSIBLE = 'This action is irreversible!';

/** Jak przenieść pozycję: zwykle, a po pytaniu także zastępując to, co zajmuje jej miejsce, albo łącząc katalogi. */
type MoveMode = 'move' | 'replace' | 'merge';
/** Pozycja czekająca na wklejenie. */
interface PasteSource {
	readonly item: ExplorerItem;
	/** Wklejenie ją przeniesie, zamiast skopiować. */
	readonly isCut: boolean;
}
/** W docelowym katalogu jest już pozycja o tej nazwie. */
interface MoveConflict {
	/** Oba są katalogami. */
	readonly canMerge: boolean;
}

const isSame = (a: ExplorerItem, b: ExplorerItem): boolean => a.uri.toString() === b.uri.toString();

/**
 * Tworzenie, kopiowanie, przenoszenie, zmiana nazwy i usuwanie plików w drzewie. Odpowiada `fileActions.ts` z VS Code,
 * który działa tylko w przeglądarce.
 */
export class FileOperations {
	private readonly mover: FileMover;
	/** Zostaje po otwarciu innego katalogu, więc można wkleić plik z poprzedniego. */
	private pasteSource: PasteSource | undefined;

	constructor(
		private readonly services: EditorServices,
		private readonly host: FileOperationsHost,
	) {
		this.mover = new FileMover(host);
	}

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
			this.startEdit(explorer, item, false, name => this.applyRename(explorer, item, name));
		}
	}

	/** Pozycja, którą przeniesie wklejenie. */
	get cutItem(): ExplorerItem | undefined {
		return this.pasteSource?.isCut ? this.pasteSource.item : undefined;
	}
	get canPaste(): boolean {
		return this.pasteSource !== undefined;
	}

	/** Wybiera zaznaczoną pozycję do przeniesienia. Na dysku nic się nie zmienia aż do wklejenia. */
	cut(): void {
		this.selectForPaste(true);
	}

	copy(): void {
		this.selectForPaste(false);
	}

	cancelCut(): void {
		if (this.cutItem) {
			this.pasteSource = undefined;
		}
	}

	/** Przenosi wyciętą albo kopiuje skopiowaną pozycję do zaznaczonego katalogu lub do tego, w którym leży zaznaczony plik. */
	async paste(): Promise<void> {
		const explorer = this.host.explorer(),
			source = this.pasteSource;
		if (!explorer || !source) {
			return;
		}
		const { item, isCut } = source,
			selected = explorer.focused ?? explorer.root,
			// Zaraz po skopiowaniu katalog jest nadal zaznaczony, a kopia ma stanąć obok niego.
			folder = isSame(selected, item) ? (selected.parent ?? selected) : folderOf(selected);
		if (isCut) {
			this.pasteSource = undefined;
		}
		if (isSame(folder, item) || isInFolder(folder.uri, item.uri)) {
			this.host.reportError('File to paste is an ancestor of the destination folder');
		} else if (!isCut) {
			await this.host.navigate(this.copyInto(explorer, item, folder));
		} else if (!isSame(folder, item.parent!)) {
			await this.moveInto(explorer, item, folder);
		}
	}

	/** Przenosi pozycję przeciągniętą myszą. Zwykle pyta, bo łatwo puścić przycisk nad innym katalogiem. */
	async drop(item: ExplorerItem, folder: ExplorerItem): Promise<void> {
		const explorer = this.host.explorer();
		if (!explorer || !(await this.confirmDrop(item, folder))) {
			return;
		}
		await this.moveInto(explorer, item, folder);
	}

	private async confirmDrop(item: ExplorerItem, folder: ExplorerItem): Promise<boolean> {
		if (!this.host.confirmsDrop()) {
			return true;
		}
		const question = `Are you sure you want to move '${item.name}' into '${folder.name}'?`,
			answer = await this.host.ask(question, '', [MOVE, MOVE_ALWAYS, CANCEL]);
		if (answer === MOVE_ALWAYS) {
			// Zgoda na to przeniesienie obowiązuje także wtedy, gdy nie udało się jej zapamiętać.
			await this.host.stopConfirmingDrop().catch(error => this.host.reportError(error.message));
		}
		return answer === MOVE || answer === MOVE_ALWAYS;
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
			unsaved ? "Your changes will be lost if you don't save them." : IRREVERSIBLE,
			[DELETE, CANCEL],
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

	private async applyRename(explorer: Explorer, item: ExplorerItem, typed: string): Promise<void> {
		try {
			await this.move(explorer, item, URI.joinPath(item.parent!.uri, cleanFileName(typed)), 'move');
		} catch (error) {
			this.host.reportError(`Unable to rename '${item.name}': ${error.message}`);
		}
	}

	private selectForPaste(isCut: boolean): void {
		const item = this.host.explorer()?.focused;
		if (item?.parent) {
			this.pasteSource = { item, isCut };
		}
	}

	/** Zajętą nazwę zmienia na `a copy.txt`, więc niczego nie zastępuje. */
	private async copyInto(explorer: Explorer, { uri, name, isDirectory }: ExplorerItem, folder: ExplorerItem): Promise<void> {
		const { files } = this.host;
		this.host.showStatus(`Copying '${name}'...`);
		try {
			// Kopia ma zawierać cały trwający zapis.
			await Promise.all(this.host.documentsIn(uri).map(document => document.whenSaved()));
			let copyName = name;
			while (await files.exists(URI.joinPath(folder.uri, copyName))) {
				copyName = nextCopyName(copyName, isDirectory);
			}
			const target = URI.joinPath(folder.uri, copyName);
			await files.copy(uri, target);
			await explorer.reveal(target);
		} catch (error) {
			this.host.reportError(`Unable to copy '${name}': ${error.message}`);
		}
		this.host.showStatus('');
	}

	/** Przenosi do innego katalogu. Gdy nazwa jest w nim zajęta, pyta, co zrobić. */
	private async moveInto(explorer: Explorer, item: ExplorerItem, folder: ExplorerItem): Promise<void> {
		const target = URI.joinPath(folder.uri, item.name);
		try {
			const conflict = await this.host.navigate(this.moveOrFindConflict(explorer, item, target)),
				mode = conflict && (await this.askAboutConflict(item, target, conflict));
			if (mode) {
				await this.host.navigate(this.move(explorer, item, target, mode));
			}
		} catch (error) {
			this.host.reportError(`Unable to move '${item.name}': ${error.message}`);
		}
	}

	/** Bez wyniku pozycja jest już przeniesiona. Inaczej jej nazwa jest zajęta. */
	private async moveOrFindConflict(explorer: Explorer, item: ExplorerItem, target: URI): Promise<MoveConflict | undefined> {
		try {
			await this.move(explorer, item, target, 'move');
			return undefined;
		} catch (error) {
			if (!isMoveConflict(error)) {
				throw error;
			}
			return { canMerge: await this.mover.canMerge(item.uri, target) };
		}
	}

	private async askAboutConflict({ name }: ExplorerItem, target: URI, { canMerge }: MoveConflict): Promise<MoveMode | undefined> {
		const hasUnsaved = this.host.documentsIn(target).some(document => document.isDirty),
			warning = hasUnsaved ? `${IRREVERSIBLE} Unsaved changes in replaced files will be lost.` : IRREVERSIBLE;
		const answer = canMerge
			? await this.host.ask(
					`A folder with the name '${name}' already exists in the destination folder. Do you want to merge or replace it?`,
					`Merging combines the contents of the folders and replaces files with the same name. ${warning}`,
					[MERGE, REPLACE, CANCEL],
				)
			: await this.host.ask(
					`A file or folder with the name '${name}' already exists in the destination folder. Do you want to replace it?`,
					warning,
					[REPLACE, CANCEL],
				);
		return answer === MERGE ? 'merge' : answer === REPLACE ? 'replace' : undefined;
	}

	/** Przenosi pozycję i pokazuje ją w nowym miejscu. */
	private async move(explorer: Explorer, item: ExplorerItem, target: URI, mode: MoveMode): Promise<void> {
		const { uri, isExpanded } = item;
		await (mode === 'merge' ? this.mover.merge(uri, target) : this.mover.move(uri, target, { overwrite: mode === 'replace' }));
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
