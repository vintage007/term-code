import { URI } from '../../upstream/editor.js';
import type { EditorServices } from '../editor/services.js';
import type { InputEvent } from '../terminal/input.js';
import { createItem, folderOf, isInFolder, type Explorer, type ExplorerItem } from '../workbench/explorer.js';
import { FileMover, isMoveConflict, type FileMoverHost } from './fileMover.js';
import { cleanFileName, nextCopyName } from './fileNames.js';
import { NameEdit } from './nameEdit.js';

export interface FileOperationsHost extends FileMoverHost {
	/** The file tree, if a folder is open. */
	explorer(): Explorer | undefined;
	hasExplorerFocus(): boolean;
	/** Shows the Explorer and moves the focus to it. */
	focusExplorer(): void;
	/** The file on the active tab. */
	activeFile(): URI | undefined;
	openFile(file: URI): Promise<unknown>;
	openUntitled(): void;
	/** Whether to ask before moving a dragged item. */
	confirmsDrop(): boolean;
	/** Remembers not to ask about this again. */
	stopConfirmingDrop(): Promise<void>;
	/** Keys pressed before the change ends wait for its result. */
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

/** How to move an item: normally, or, after a question, also replacing what takes its place or merging the folders. */
type MoveMode = 'move' | 'replace' | 'merge';
/** An item waiting to be pasted. */
interface PasteSource {
	readonly item: ExplorerItem;
	/** Pasting will move it instead of copying it. */
	readonly isCut: boolean;
}
/** The target folder already has an item with this name. */
interface MoveConflict {
	/** Both are folders. */
	readonly canMerge: boolean;
}

const isSame = (a: ExplorerItem, b: ExplorerItem): boolean => a.uri.toString() === b.uri.toString();

/**
 * Creating, copying, moving, renaming and deleting files in the tree. Corresponds to `fileActions.ts` from VS Code, which works only in a
 * browser.
 */
export class FileOperations {
	private readonly mover: FileMover;
	/** Stays after another folder is opened, so a file from the previous one can be pasted. */
	private pasteSource: PasteSource | undefined;

	constructor(
		private readonly services: EditorServices,
		private readonly host: FileOperationsHost,
	) {
		this.mover = new FileMover(host);
	}

	/** Asks for a name in the tree, in the selected folder or next to the selected file. */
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

	/** The item that pasting will move. */
	get cutItem(): ExplorerItem | undefined {
		return this.pasteSource?.isCut ? this.pasteSource.item : undefined;
	}
	get canPaste(): boolean {
		return this.pasteSource !== undefined;
	}

	/** Chooses the selected item to be moved. Nothing changes on disk until it is pasted. */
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

	/** Moves the cut item or copies the copied one to the selected folder or to the one that contains the selected file. */
	async paste(): Promise<void> {
		const explorer = this.host.explorer(),
			source = this.pasteSource;
		if (!explorer || !source) {
			return;
		}
		const { item, isCut } = source,
			selected = explorer.focused ?? explorer.root,
			// Right after copying, the folder is still selected, and the copy should go next to it.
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

	/** Moves an item dragged with the mouse. It usually asks, because it is easy to release the button over a different folder. */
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
			// The approval for this move holds also when it could not be remembered.
			await this.host.stopConfirmingDrop().catch(error => this.host.reportError(error.message));
		}
		return answer === MOVE || answer === MOVE_ALWAYS;
	}

	async delete(): Promise<void> {
		const explorer = this.host.explorer();
		// Without waiting, so that the question covers the list before the next key.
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

	/** Enter confirms the name and Escape gives it up. Tab has nowhere to go. The other keys edit the field. */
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

	/** The item that commands concern: the one selected in the Explorer, and outside it the active file. */
	private async selectedItem(explorer: Explorer): Promise<ExplorerItem | undefined> {
		const file = this.host.activeFile();
		return this.host.hasExplorerFocus() || !file ? explorer.focused : explorer.reveal(file);
	}

	/** The open folder cannot be changed from inside itself. */
	private canChange(item: ExplorerItem | undefined): item is ExplorerItem {
		if (!item) {
			// E.g. the active file from the `.git` folder, which the tree does not show.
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

	/** Changes a taken name to `a copy.txt`, so it replaces nothing. */
	private async copyInto(explorer: Explorer, { uri, name, isDirectory }: ExplorerItem, folder: ExplorerItem): Promise<void> {
		const { files } = this.host;
		this.host.showStatus(`Copying '${name}'...`);
		try {
			// The copy should contain the whole save in progress.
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

	/** Moves to another folder. When the name is taken there, asks what to do. */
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

	/** Without a result the item is already moved. Otherwise its name is taken. */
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

	/** Moves an item and shows it in its new place. */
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
		// Also after an error, because part of the folder's contents may already be gone.
		await explorer.load(item.parent!);
		const { items } = explorer;
		if (!items.includes(item)) {
			explorer.focus(items[Math.min(index, items.length - 1)] ?? explorer.root);
		}
	}
}

function deleteQuestion({ name, isDirectory, isSymbolicLink }: ExplorerItem): string {
	// Removing a link does not touch the folder it points to.
	const contents = isDirectory && !isSymbolicLink ? ' and its contents' : '';
	return `Are you sure you want to permanently delete '${name}'${contents}?`;
}

function unsavedQuestion({ name, isDirectory }: ExplorerItem, count: number): string {
	if (!isDirectory) {
		return `You are deleting ${name} with unsaved changes. Do you want to continue?`;
	}
	return `You are deleting a folder ${name} with unsaved changes in ${count === 1 ? '1 file' : `${count} files`}. Do you want to continue?`;
}
