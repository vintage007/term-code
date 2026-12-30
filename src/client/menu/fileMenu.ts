import { MenuId, MenuRegistry } from '../../upstream/commands.js';
import { ContextKeyExpr, type ContextKeyExpression } from '../../upstream/editor.js';

/** The window state that the availability of menu items depends on. The program window sets it before every command. */
export const MenuContext = {
	/** The focus is on the file list, in the terminal. Names from VS Code. */
	inExplorer: ContextKeyExpr.has('filesExplorerFocus'),
	inTerminal: ContextKeyExpr.has('terminalFocus'),
	hasTerminalSelection: ContextKeyExpr.has('terminalTextSelected'),
	hasFolder: ContextKeyExpr.equals('workbenchState', 'folder'),
	hasEditor: ContextKeyExpr.has('editorIsOpen'),
	hasFile: ContextKeyExpr.has('fileIsOpen'),
	hasUnsavedFiles: ContextKeyExpr.has('dirtyWorkingCopies'),
	/** The active file has a version on disk. */
	canRevert: ContextKeyExpr.has('activeEditorCanRevert'),
	/** An item is selected in the Explorer, or the active file is in the open folder. */
	hasSelectedItem: ContextKeyExpr.has('explorerItemSelected'),
	/** An Explorer item was cut. The name is from VS Code. */
	hasCutItem: ContextKeyExpr.has('explorerResourceCut'),
	/** An Explorer item was cut or copied. The name is from VS Code. */
	canPasteFile: ContextKeyExpr.has('fileCopied'),
	/** These four concern a tab: the active one or the one on which the menu was opened. Names from VS Code. */
	hasOtherEditors: ContextKeyExpr.notEquals('groupEditorsCount', '1'),
	hasEditorsToTheRight: ContextKeyExpr.has('activeEditorIsLastInGroup').negate(),
	isEditorDirty: ContextKeyExpr.has('activeEditorIsDirty'),
	hasEditorFile: ContextKeyExpr.has('isFileSystemResource'),
	/** The group of the selected change on the list in the "Source Control" view. The name is from VS Code. */
	inMergeGroup: ContextKeyExpr.equals('scmResourceGroup', 'merge'),
	inStagedGroup: ContextKeyExpr.equals('scmResourceGroup', 'index'),
	inChangesGroup: ContextKeyExpr.equals('scmResourceGroup', 'workingTree'),
	/** There is something to commit, something to amend and somewhere to push the current branch. */
	canCommit: ContextKeyExpr.has('scmCanCommit'),
	canAmend: ContextKeyExpr.has('scmCanAmend'),
	canPush: ContextKeyExpr.has('scmCanPush'),
	/** The name is from VS Code. */
	isMerging: ContextKeyExpr.has('gitMergeInProgress'),
	/** The focus is in the commit history. The value is the kind of the selected line. */
	inHistory: ContextKeyExpr.has('scmHistoryRow'),
	inComparison: ContextKeyExpr.equals('scmHistoryRow', 'comparison'),
	/** The current branch is at the selected commit. */
	isCurrentCommit: ContextKeyExpr.has('scmHistoryItemIsCurrent'),
	/** The current branch has a counterpart on the server. The name is from VS Code. */
	hasRemoteBranch: ContextKeyExpr.has('scmCurrentHistoryItemRefHasRemote'),
	/** The focus is in the file history below the Explorer. */
	inTimeline: ContextKeyExpr.has('timelineFocus'),
	/** A folder is selected in the Explorer. The name is from VS Code. */
	isFolderSelected: ContextKeyExpr.has('explorerResourceIsFolder'),
	/** The file on the tab is in the open folder. */
	isEditorInFolder: ContextKeyExpr.has('editorIsInFolder'),
} as const;

/** `&&` goes before the letter that chooses an item, as in VS Code. If `isShown` is not met, the item is not visible at all. */
type MenuItem = readonly [id: string, title: string, isEnabled?: ContextKeyExpression, isShown?: ContextKeyExpression];

/**
 * The "File" menu: names, order and letters are from VS Code. VS Code has "New Folder", "Rename" and "Delete Permanently" only in the
 * right-click menu.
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
	// The only item that shows whether it is on. In VS Code it has its own group, but then the menu does not fit in 80×24.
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
