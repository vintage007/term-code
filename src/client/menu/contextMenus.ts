import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr } from '../../upstream/editor.js';
import { SearchContext } from '../../upstream/textSearch.js';
import { MenuContext, registerMenu } from './fileMenu.js';

/** Lista obok przycisku „Commit”. VS Code buduje ją bez rejestru menu, więc nie ma dla niej nazwy. */
export const COMMIT_MENU = new MenuId('SCMActionButton');

/**
 * Menu pod prawym przyciskiem myszy: nazwy, grupy i kolejność są z VS Code (`fileActions.contribution.ts`,
 * `editor.contribution.ts`, `searchActions*.ts`, `clipboard.ts`, `terminalMenus.ts`). Każda pozycja
 * ma też skrót albo jest w palecie poleceń.
 */
export function registerContextMenus(): void {
	registerMenu(MenuId.ExplorerContext, {
		navigation: [
			['explorer.newFile', 'New File...'],
			['explorer.newFolder', 'New Folder...'],
			['openInIntegratedTerminal', 'Open in Integrated Terminal'],
		],
		'4_search': [['filesExplorer.findInFolder', 'Find in Folder...']],
		'4_timeline': [['files.openTimeline', 'Open Timeline', MenuContext.isFolderSelected.negate()]],
		'5_cutcopypaste': [
			['filesExplorer.cut', 'Cut', MenuContext.hasSelectedItem],
			['filesExplorer.copy', 'Copy', MenuContext.hasSelectedItem],
			['filesExplorer.paste', 'Paste', MenuContext.canPasteFile],
		],
		'6_copypath': [
			['copyFilePath', 'Copy Path'],
			// Główny katalog nie ma ścieżki względem siebie. VS Code kopiuje wtedy pusty tekst.
			['copyRelativeFilePath', 'Copy Relative Path', MenuContext.hasSelectedItem],
		],
		'7_modification': [
			['renameFile', 'Rename...', MenuContext.hasSelectedItem],
			['deleteFile', 'Delete Permanently', MenuContext.hasSelectedItem],
		],
	});
	registerEditorMenus();
	registerSearchMenu();
	registerSourceControlMenus();
	registerTerminalMenus();
}

/** Nazwy i kolejność są z rozszerzenia Git w VS Code. Tam wybieranie do commita jest tylko pod ikoną, a tu też w menu. */
function registerSourceControlMenus(): void {
	const { inMergeGroup, inStagedGroup, inChangesGroup } = MenuContext;
	const actions = [
		['git.stage', 'Stage Changes', undefined, ContextKeyExpr.or(inMergeGroup, inChangesGroup)],
		['git.unstage', 'Unstage Changes', undefined, inStagedGroup],
		['git.clean', 'Discard Changes', undefined, inChangesGroup],
	] as const;
	registerMenu(MenuId.SCMResourceContext, {
		navigation: [
			['git.openChange', 'Open Changes', undefined, inMergeGroup.negate()],
			['git.openFile', 'Open File'],
		],
		'1_modification': actions,
	});
	registerMenu(MenuId.SCMResourceGroupContext, { '1_modification': actions });
	registerCommitMenu();
	registerHistoryMenus();
}

/** Zestaw i kolejność wybrał autor. Z VS Code są dwie pierwsze pozycje. Z klawiatury menu otwiera `→` na przycisku. */
function registerCommitMenu(): void {
	const { canCommit, canAmend, canPush, isMerging } = MenuContext;
	registerMenu(COMMIT_MENU, {
		'1_commit': [
			['git.commitAndPush', 'Commit & Push', ContextKeyExpr.and(canCommit, canPush)],
			['git.commitAmend', 'Commit (Amend)', canAmend],
			['git.commitToNewBranch', 'Create New Branch & Commit', ContextKeyExpr.and(canCommit, isMerging.negate())],
		],
		'2_force': [
			['git.commitAndForcePush', 'Commit & Force Push', ContextKeyExpr.and(canCommit, canPush)],
			['git.commitAmendAndForcePush', 'Amend & Force Push', ContextKeyExpr.and(canAmend, canPush)],
		],
	});
}

/** Nazwy i kolejność są z VS Code. Odwracania, cofania i resetu commita VS Code w tym menu nie ma. */
function registerHistoryMenus(): void {
	const { isCurrentCommit, hasRemoteBranch } = MenuContext;
	registerMenu(MenuId.SCMHistoryItemContext, {
		'1_checkout': [['git.graph.checkoutDetached', 'Checkout (Detached)', isCurrentCommit.negate()]],
		'2_branch': [['git.branch', 'Create Branch...']],
		'3_tag': [['git.createTag', 'Create Tag...']],
		'4_modify': [
			['git.graph.cherryPick', 'Cherry Pick', isCurrentCommit.negate()],
			['git.graph.revert', 'Revert Commit'],
			['git.undoCommit', 'Undo Last Commit', undefined, isCurrentCommit],
			['git.graph.reset', 'Reset to Commit...', undefined, isCurrentCommit.negate()],
		],
		'5_compare': [
			['git.graph.compareWithRemote', 'Compare with Remote', hasRemoteBranch],
			['git.graph.compareRef', 'Compare with...'],
		],
		'9_copy': [
			['git.copyCommitId', 'Copy Commit ID'],
			['git.copyCommitMessage', 'Copy Commit Message'],
		],
	});
	registerMenu(MenuId.SCMHistoryItemChangeContext, {
		'0_view': [
			['list.select', 'Open Changes'],
			['workbench.scm.action.graph.openFile', 'Open File'],
		],
	});
	registerMenu(MenuId.TimelineItemContext, {
		'1_actions': [['list.select', 'Open Changes']],
		'5_copy': [
			['git.copyCommitId', 'Copy Commit ID'],
			['git.copyCommitMessage', 'Copy Commit Message'],
		],
	});
}

function registerEditorMenus(): void {
	const clipboard = [
		['editor.action.clipboardCutAction', 'Cut'],
		['editor.action.clipboardCopyAction', 'Copy'],
		['editor.action.clipboardPasteAction', 'Paste'],
	] as const;
	registerMenu(MenuId.EditorContext, {
		'9_cutcopypaste': clipboard,
		z_commands: [['workbench.action.showCommands', 'Command Palette...']],
	});
	// Pola tekstowe. „Undo”, „Redo” i „Select All” rejestruje w tym menu sam VS Code (`editorExtensions.ts`).
	registerMenu(MenuId.SimpleEditorContext, { '9_cutcopypaste': clipboard });
	// Karta.
	registerMenu(MenuId.EditorTitleContext, {
		'1_close': [
			['workbench.action.closeActiveEditor', 'Close'],
			['workbench.action.closeOtherEditors', 'Close Others', MenuContext.hasOtherEditors],
			['workbench.action.closeEditorsToTheRight', 'Close to the Right', MenuContext.hasEditorsToTheRight],
			['workbench.action.closeUnmodifiedEditors', 'Close Saved'],
			['workbench.action.closeEditorsInGroup', 'Close All'],
		],
		'1_close_save': [
			['workbench.action.files.save', 'Save', undefined, MenuContext.isEditorDirty],
			['workbench.action.files.saveAs', 'Save As...', undefined, MenuContext.isEditorDirty],
		],
		'1_cutcopypaste': [
			['copyFilePath', 'Copy Path', undefined, MenuContext.hasEditorFile],
			['copyRelativeFilePath', 'Copy Relative Path', undefined, MenuContext.hasEditorFile],
		],
		'2_files': [['revealInExplorer', 'Reveal in Explorer View', MenuContext.isEditorInFolder, MenuContext.hasEditorFile]],
	});
	// Pasek za ostatnią kartą i okno bez kart.
	for (const menu of [MenuId.EditorTabsBarContext, MenuId.EmptyEditorGroupContext]) {
		registerMenu(menu, {
			'1_file': [
				['workbench.action.files.newUntitledFile', 'New Text File'],
				['workbench.action.quickOpen', 'Open File...'],
			],
		});
	}
}

function registerSearchMenu(): void {
	const { ReplaceActiveKey, MatchFocusKey, FileFocusKey } = SearchContext;
	registerMenu(MenuId.SearchContext, {
		search: [
			['search.action.replace', 'Replace', undefined, ContextKeyExpr.and(ReplaceActiveKey, MatchFocusKey)],
			['search.action.replaceAllInFile', 'Replace All', undefined, ContextKeyExpr.and(ReplaceActiveKey, FileFocusKey)],
			['search.action.remove', 'Dismiss'],
		],
		search_2: [
			['search.action.copyMatch', 'Copy'],
			['search.action.copyPath', 'Copy Path', undefined, FileFocusKey],
			['search.action.copyAll', 'Copy All'],
		],
		search_3: [['search.action.revealInSideBar', 'Reveal in Explorer View', undefined, FileFocusKey]],
	});
}

function registerTerminalMenus(): void {
	registerMenu(MenuId.TerminalInstanceContext, {
		'3_edit': [
			['workbench.action.terminal.copySelection', 'Copy', MenuContext.hasTerminalSelection],
			['workbench.action.terminal.paste', 'Paste'],
			['workbench.action.terminal.selectAll', 'Select All'],
		],
		'5_clear': [['workbench.action.terminal.clear', 'Clear']],
		'7_kill': [['workbench.action.terminal.kill', 'Kill Terminal']],
	});
	registerMenu(MenuId.TerminalTabContext, { '7_kill': [['workbench.action.terminal.kill', 'Kill Terminal']] });
	registerMenu(MenuId.TerminalTabEmptyAreaContext, { '1_create': [['workbench.action.terminal.new', 'New Terminal']] });
}
