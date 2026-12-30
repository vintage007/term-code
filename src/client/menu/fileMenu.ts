import { MenuId, MenuRegistry } from '../../upstream/commands.js';
import { ContextKeyExpr, type ContextKeyExpression } from '../../upstream/editor.js';

/** Stan okna, od którego zależy dostępność pozycji menu. Ustawia go okno programu przed każdym poleceniem. */
export const MenuContext = {
	/** Fokus jest na liście plików, w terminalu. Nazwy z VS Code. */
	inExplorer: ContextKeyExpr.has('filesExplorerFocus'),
	inTerminal: ContextKeyExpr.has('terminalFocus'),
	hasTerminalSelection: ContextKeyExpr.has('terminalTextSelected'),
	hasFolder: ContextKeyExpr.equals('workbenchState', 'folder'),
	hasEditor: ContextKeyExpr.has('editorIsOpen'),
	hasFile: ContextKeyExpr.has('fileIsOpen'),
	hasUnsavedFiles: ContextKeyExpr.has('dirtyWorkingCopies'),
	/** Aktywny plik ma wersję na dysku. */
	canRevert: ContextKeyExpr.has('activeEditorCanRevert'),
	/** Zaznaczono pozycję w eksploratorze albo aktywny plik leży w otwartym katalogu. */
	hasSelectedItem: ContextKeyExpr.has('explorerItemSelected'),
	/** Wycięto pozycję eksploratora. Nazwa z VS Code. */
	hasCutItem: ContextKeyExpr.has('explorerResourceCut'),
	/** Wycięto albo skopiowano pozycję eksploratora. Nazwa z VS Code. */
	canPasteFile: ContextKeyExpr.has('fileCopied'),
	/** Te cztery dotyczą karty: aktywnej albo tej, na której otwarto menu. Nazwy z VS Code. */
	hasOtherEditors: ContextKeyExpr.notEquals('groupEditorsCount', '1'),
	hasEditorsToTheRight: ContextKeyExpr.has('activeEditorIsLastInGroup').negate(),
	isEditorDirty: ContextKeyExpr.has('activeEditorIsDirty'),
	hasEditorFile: ContextKeyExpr.has('isFileSystemResource'),
	/** Grupa wybranej zmiany na liście w widoku „Source Control”. Nazwa z VS Code. */
	inMergeGroup: ContextKeyExpr.equals('scmResourceGroup', 'merge'),
	inStagedGroup: ContextKeyExpr.equals('scmResourceGroup', 'index'),
	inChangesGroup: ContextKeyExpr.equals('scmResourceGroup', 'workingTree'),
	/** Jest co zatwierdzić, jest co poprawić i jest dokąd wysłać bieżącą gałąź. */
	canCommit: ContextKeyExpr.has('scmCanCommit'),
	canAmend: ContextKeyExpr.has('scmCanAmend'),
	canPush: ContextKeyExpr.has('scmCanPush'),
	/** Nazwa z VS Code. */
	isMerging: ContextKeyExpr.has('gitMergeInProgress'),
	/** Fokus jest w historii commitów. Wartość to rodzaj wybranego wiersza. */
	inHistory: ContextKeyExpr.has('scmHistoryRow'),
	inComparison: ContextKeyExpr.equals('scmHistoryRow', 'comparison'),
	/** Na wybranym commicie stoi bieżąca gałąź. */
	isCurrentCommit: ContextKeyExpr.has('scmHistoryItemIsCurrent'),
	/** Bieżąca gałąź ma odpowiednik na serwerze. Nazwa z VS Code. */
	hasRemoteBranch: ContextKeyExpr.has('scmCurrentHistoryItemRefHasRemote'),
	/** Fokus jest w historii pliku pod eksploratorem. */
	inTimeline: ContextKeyExpr.has('timelineFocus'),
	/** W eksploratorze zaznaczono katalog. Nazwa z VS Code. */
	isFolderSelected: ContextKeyExpr.has('explorerResourceIsFolder'),
	/** Plik z karty leży w otwartym katalogu. */
	isEditorInFolder: ContextKeyExpr.has('editorIsInFolder'),
} as const;

/** `&&` stoi przed literą, która wybiera pozycję, jak w VS Code. Bez spełnionego `isShown` pozycji w ogóle nie widać. */
type MenuItem = readonly [id: string, title: string, isEnabled?: ContextKeyExpression, isShown?: ContextKeyExpression];

/**
 * Menu „File”: nazwy, kolejność i litery są z VS Code. „New Folder”, „Rename” i „Delete Permanently” VS Code ma tylko
 * w menu pod prawym przyciskiem myszy.
 */
const GROUPS: Readonly<Record<string, readonly MenuItem[]>> = {
	'1_new': [
		['workbench.action.files.newUntitledFile', '&&New Text File'],
		['explorer.newFile', 'New F&&ile...'],
		['explorer.newFolder', 'New Fold&&er...', MenuContext.hasFolder],
	],
	'2_open': [
		['workbench.action.files.openFileFolder', '&&Open...'],
		['workbench.action.files.openFolder', 'Open &&Folder...'],
	],
	'4_save': [
		['workbench.action.files.save', '&&Save', MenuContext.hasFile],
		['workbench.action.files.saveAs', 'Save &&As...', MenuContext.hasFile],
		['workbench.action.files.saveAll', 'Save A&&ll', MenuContext.hasUnsavedFiles],
	],
	'5_modification': [
		['renameFile', '&&Rename...', MenuContext.hasSelectedItem],
		['deleteFile', '&&Delete Permanently', MenuContext.hasSelectedItem],
	],
	'6_close': [
		['workbench.action.files.revert', 'Re&&vert File', MenuContext.canRevert],
		['workbench.action.closeActiveEditor', '&&Close Editor', MenuContext.hasEditor],
		['workbench.action.closeFolder', 'Close &&Folder', MenuContext.hasFolder],
	],
	z_Exit: [['workbench.action.quit', 'E&&xit']],
};

export function registerMenu(menu: MenuId, groups: Readonly<Record<string, readonly MenuItem[]>>): void {
	for (const [group, items] of Object.entries(groups)) {
		items.forEach(([id, title, precondition, when], order) =>
			MenuRegistry.appendMenuItem(menu, { group, order, when, command: { id, title, precondition } }),
		);
	}
}

export function registerFileMenu(): void {
	registerMenu(MenuId.MenubarFileMenu, GROUPS);
	// Jedyna pozycja, która pokazuje, czy jest włączona. W VS Code ma własną grupę, ale wtedy menu nie mieści się w 80×24.
	MenuRegistry.appendMenuItem(MenuId.MenubarFileMenu, {
		group: '4_save',
		order: Number.MAX_SAFE_INTEGER,
		command: {
			id: 'workbench.action.toggleAutoSave',
			title: 'A&&uto Save',
			toggled: ContextKeyExpr.notEquals('config.files.autoSave', 'off'),
		},
	});
}
