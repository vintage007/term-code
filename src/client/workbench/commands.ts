import {
	DEFAULT_COMMANDS_TO_SKIP_SHELL,
	KeybindingsRegistry,
	KeybindingWeight,
	KeyChord,
	KeyCode,
	KeyMod,
	MenuId,
	MenuRegistry,
	SelectAllCommand,
} from '../../upstream/commands.js';
import { CommandsRegistry, ContextKeyExpr, EditorContextKeys, type ContextKeyExpression } from '../../upstream/editor.js';
import {
	CONTEXT_KEYBINDING_FOCUS as inKeybindingsList,
	CONTEXT_KEYBINDINGS_EDITOR as inKeybindings,
	CONTEXT_KEYBINDINGS_SEARCH_FOCUS as inKeybindingsSearch,
	CONTEXT_KEYBINDINGS_SEARCH_HAS_VALUE,
} from '../../upstream/keybindings.js';
import { QuickPickFocus } from '../../upstream/quickInput.js';
import { ACCEPT_COMMIT } from '../scm/sourceControlView.js';
import { SearchContext, SearchStateKey, SearchUIState } from '../../upstream/textSearch.js';
import { registerContextMenus } from '../menu/contextMenus.js';
import { registerEditMenu } from '../menu/editMenu.js';
import { MenuContext, registerFileMenu } from '../menu/fileMenu.js';
import { registerSelectionMenu, TOGGLE_MULTI_CURSOR_MODIFIER } from '../menu/selectionMenu.js';
import type { Workbench } from './workbench.js';

export const COMMAND_PALETTE_PREFIX = '>';
const FOCUS_MENU_BAR = 'workbench.actions.menubar.focus';

const { inExplorer, inTerminal } = MenuContext,
	inList = ContextKeyExpr.has('listFocus'),
	inTerminalSelection = ContextKeyExpr.and(inTerminal, MenuContext.hasTerminalSelection),
	{ SearchViewFocusedKey: inSearchView, ReplaceActiveKey: isReplaceActive } = SearchContext,
	{ inMergeGroup, inStagedGroup, inChangesGroup, inHistory, inComparison, inTimeline } = MenuContext,
	inChangeList = ContextKeyExpr.or(inMergeGroup, inStagedGroup, inChangesGroup),
	inTextInput = EditorContextKeys.textInputFocus,
	hasNotification = ContextKeyExpr.has('notificationToastsVisible'),
	isInComparison = ContextKeyExpr.has('textCompareEditorActive'),
	inQuickInput = ContextKeyExpr.has('inQuickOpen'),
	inFilePicker = ContextKeyExpr.and(inQuickInput, ContextKeyExpr.has('inFilesPicker'));
const digit = (index: number): number => KeyMod.Alt | (KeyCode.Digit0 + index);
const PAGE_DOWN = [KeyCode.PageDown, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
	PAGE_UP = [KeyCode.PageUp, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft];

type Definition = readonly [
	id: string,
	/** The name in the command palette; without it the command is available only through a shortcut. */
	title: string | undefined,
	/** `context` is the tab on which the menu was opened, or `args` from the shortcut; from the palette there is none. */
	run: (workbench: Workbench, context: unknown) => unknown,
	keys?: readonly number[],
	when?: ContextKeyExpression,
];

/** The window's commands. Identifiers, names and shortcuts are from VS Code; `docs/differences.md` describes the deviations. */
const COMMANDS: readonly Definition[] = [
	// In VS Code a menu letter takes `Alt+F`. In the terminal the shell gets both shortcuts, so `mc` and `htop` have their `F10`.
	[
		FOCUS_MENU_BAR,
		'Focus Application Menu',
		(w, context) => w.openMenu(context),
		[KeyCode.F10, KeyMod.Alt | KeyCode.KeyF, KeyMod.Alt | KeyCode.F10],
	],
	['workbench.action.files.newUntitledFile', 'File: New Untitled Text File', w => w.newUntitledFile(), [KeyMod.CtrlCmd | KeyCode.KeyN]],
	// VS Code has no shortcuts for these two commands. They start with `Ctrl+K`, so they work everywhere, also from the terminal.
	[
		'explorer.newFile',
		'File: New File...',
		w => w.navigate(w.fileOperations.create(false)),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyN)],
	],
	[
		'explorer.newFolder',
		'File: New Folder...',
		w => w.navigate(w.fileOperations.create(true)),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.Shift | KeyCode.KeyN)],
	],
	// One window for files and folders, as in VS Code on macOS.
	['workbench.action.files.openFileFolder', 'File: Open...', w => w.openFileOrFolderDialog(), [KeyMod.CtrlCmd | KeyCode.KeyO]],
	[
		'workbench.action.files.openFolder',
		'File: Open Folder...',
		w => w.openFolderDialog(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyO)],
	],
	[
		'workbench.action.closeFolder',
		'Workspaces: Close Workspace',
		w => w.closeFolder(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyF)],
	],
	[
		'workbench.action.files.saveAs',
		'File: Save As...',
		(w, context) => w.saveAs(w.documentFor(context)),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyS],
	],
	['renameFile', 'File: Rename...', w => w.navigate(w.fileOperations.rename()), [KeyCode.F2], inExplorer],
	// An Apple keyboard has no separate Delete.
	[
		'deleteFile',
		'File: Delete Permanently',
		w => w.fileOperations.delete(),
		[KeyCode.Delete, KeyCode.Backspace, KeyMod.Shift | KeyCode.Delete],
		inExplorer,
	],
	['filesExplorer.cut', undefined, w => w.fileOperations.cut(), [KeyMod.CtrlCmd | KeyCode.KeyX], inExplorer],
	['filesExplorer.copy', undefined, w => w.fileOperations.copy(), [KeyMod.CtrlCmd | KeyCode.KeyC], inExplorer],
	['filesExplorer.paste', undefined, w => w.fileOperations.paste(), [KeyMod.CtrlCmd | KeyCode.KeyV], inExplorer],
	[
		'filesExplorer.cancelCut',
		undefined,
		w => w.fileOperations.cancelCut(),
		[KeyCode.Escape],
		ContextKeyExpr.and(inExplorer, MenuContext.hasCutItem, hasNotification.negate()),
	],
	[
		'copyFilePath',
		'File: Copy Path of Active File',
		(w, context) => w.copyPath(w.resourceFor(context)),
		[KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyC],
		ContextKeyExpr.and(EditorContextKeys.focus.toNegated(), SearchContext.FileFocusKey.toNegated()),
	],
	[
		'copyRelativeFilePath',
		'File: Copy Relative Path of Active File',
		(w, context) => w.copyRelativePath(w.resourceFor(context)),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyMod.Alt | KeyCode.KeyC],
		EditorContextKeys.focus.toNegated(),
	],
	[
		'workbench.action.files.copyPathOfActiveFile',
		undefined,
		w => w.copyPath(w.activeFile),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyP)],
	],
	['revealInExplorer', undefined, (w, context) => w.navigate(w.revealInExplorer(w.resourceFor(context)))],
	[
		'workbench.files.action.showActiveFileInExplorer',
		'File: Reveal Active File in Explorer View',
		w => w.navigate(w.revealInExplorer(w.activeFile)),
	],
	['workbench.action.files.save', 'File: Save', (w, context) => w.save(w.documentFor(context)), [KeyMod.CtrlCmd | KeyCode.KeyS]],
	['workbench.action.files.saveAll', 'File: Save All', w => w.saveAll(), [KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyS)]],
	['workbench.action.files.revert', 'File: Revert File', w => w.revert()],
	[
		'workbench.action.closeActiveEditor',
		'View: Close Editor',
		(w, context) => w.closeEditor(w.tabFor(context)),
		[KeyMod.CtrlCmd | KeyCode.KeyW, KeyMod.CtrlCmd | KeyCode.F4],
	],
	['workbench.action.closeOtherEditors', 'View: Close Other Editors in Group', (w, context) => w.closeOtherEditors(w.tabFor(context))],
	[
		'workbench.action.closeEditorsToTheRight',
		'View: Close Editors to the Right in Group',
		(w, context) => w.closeEditorsToTheRight(w.tabFor(context)),
	],
	[
		'workbench.action.closeUnmodifiedEditors',
		'View: Close Saved Editors in Group',
		w => w.closeSavedEditors(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyU)],
	],
	[
		'workbench.action.closeEditorsInGroup',
		'View: Close All Editors in Group',
		w => w.closeAllEditors(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyW)],
	],
	[
		'workbench.action.nextEditor',
		'View: Open Next Editor',
		w => w.switchEditor(1),
		[KeyMod.CtrlCmd | KeyCode.PageDown, KeyMod.CtrlCmd | KeyCode.BracketRight],
	],
	[
		'workbench.action.previousEditor',
		'View: Open Previous Editor',
		w => w.switchEditor(-1),
		[KeyMod.CtrlCmd | KeyCode.PageUp, KeyMod.CtrlCmd | KeyCode.BracketLeft],
	],
	// The shortcut with `Ctrl+K` comes first, because it works in every terminal, and lists show the first one. The second is from VS Code.
	[
		'workbench.action.moveEditorLeftInGroup',
		'View: Move Editor Left',
		w => w.moveEditor(-1),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.Shift | KeyCode.LeftArrow), KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.PageUp],
	],
	[
		'workbench.action.moveEditorRightInGroup',
		'View: Move Editor Right',
		w => w.moveEditor(1),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.Shift | KeyCode.RightArrow), KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.PageDown],
	],
	...Array.from({ length: 9 }, (_, i): Definition => [
		`workbench.action.openEditorAtIndex${i + 1}`,
		undefined,
		w => w.openEditorAt(i),
		[digit(i + 1)],
	]),
	[
		'workbench.action.toggleSidebarVisibility',
		'View: Toggle Primary Side Bar Visibility',
		w => w.toggleSideBar(),
		[KeyMod.CtrlCmd | KeyCode.KeyB],
	],
	// As in VS Code, from the Explorer the same shortcut goes back to the editor.
	['workbench.view.explorer', 'View: Show Explorer', w => w.toggleExplorerFocus(), [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE]],
	['workbench.view.search', 'View: Show Search', w => w.showSearch()],
	// The shortcut with `Ctrl+K` comes first, because it works in every terminal, and lists show the first one. The second is from VS Code.
	[
		'workbench.view.scm',
		'View: Show Source Control',
		w => w.showSourceControl(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyG), KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyG],
	],
	['workbench.action.focusSideBar', 'View: Focus into Primary Side Bar', w => w.focusSideBar(), [KeyMod.CtrlCmd | KeyCode.Digit0]],
	['workbench.action.focusActiveEditorGroup', 'View: Focus Active Editor Group', w => w.focusEditor()],
	['workbench.action.focusFirstEditorGroup', 'View: Focus First Editor Group', w => w.focusEditor(), [KeyMod.CtrlCmd | KeyCode.Digit1]],
	['workbench.action.focusNextPart', 'View: Focus Next Part', w => w.focusNextPart(1), [KeyCode.F6]],
	['workbench.action.focusPreviousPart', 'View: Focus Previous Part', w => w.focusNextPart(-1), [KeyMod.Shift | KeyCode.F6]],
	['workbench.action.togglePanel', 'View: Toggle Panel Visibility', w => w.togglePanel()],
	['workbench.action.toggleMaximizedPanel', 'View: Toggle Maximized Panel', w => w.toggleMaximizedPanel()],
	['workbench.action.quit', undefined, w => w.quit(), [KeyMod.CtrlCmd | KeyCode.KeyQ]],
	['notifications.hideToasts', undefined, w => w.hideNotification(), [KeyCode.Escape], hasNotification],

	// `F1` comes first, because `Ctrl+Shift+P` arrives only from terminals with extended keys, and lists show the first shortcut.
	[
		'workbench.action.showCommands',
		'Show All Commands',
		w => w.showQuickAccess(COMMAND_PALETTE_PREFIX),
		[KeyCode.F1, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP],
	],
	[
		'workbench.action.quickOpen',
		'Go to File...',
		w => w.showQuickAccess(''),
		[KeyMod.CtrlCmd | KeyCode.KeyP, KeyMod.CtrlCmd | KeyCode.KeyE],
	],

	['editor.action.clipboardCopyAction', 'Copy', w => w.copy(), [KeyMod.CtrlCmd | KeyCode.KeyC], inTextInput],
	['editor.action.clipboardCutAction', 'Cut', w => w.cut(), [KeyMod.CtrlCmd | KeyCode.KeyX], inTextInput],
	['editor.action.clipboardPasteAction', 'Paste', w => w.paste(), [KeyMod.CtrlCmd | KeyCode.KeyV], inTextInput],
	[TOGGLE_MULTI_CURSOR_MODIFIER, 'Toggle Multi-Cursor Modifier', w => w.toggleMultiCursorModifier()],

	// `Ctrl+J` works in every terminal, and a classic one sends Ctrl with a backtick the same way as `Ctrl+Space`.
	[
		'workbench.action.terminal.toggleTerminal',
		'View: Toggle Terminal',
		w => w.toggleTerminal(),
		[KeyMod.CtrlCmd | KeyCode.KeyJ, KeyMod.CtrlCmd | KeyCode.Backquote],
	],
	[
		'workbench.action.terminal.new',
		'Terminal: Create New Terminal',
		w => w.createTerminal(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Backquote],
	],
	// VS Code has this command only in the menu.
	['openInIntegratedTerminal', 'Terminal: Open in Integrated Terminal', w => w.openInTerminal()],
	['workbench.action.terminal.focus', 'Terminal: Focus Terminal', w => w.showPanel()],
	[
		'workbench.action.terminal.kill',
		'Terminal: Kill the Active Terminal Instance',
		w => w.panel.kill(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyW],
		inTerminal,
	],
	[
		'workbench.action.terminal.focusNext',
		'Terminal: Focus Next Terminal Group',
		w => w.panel.switchTerminal(1),
		[KeyMod.CtrlCmd | KeyCode.PageDown, KeyMod.CtrlCmd | KeyCode.BracketRight],
		inTerminal,
	],
	[
		'workbench.action.terminal.focusPrevious',
		'Terminal: Focus Previous Terminal Group',
		w => w.panel.switchTerminal(-1),
		[KeyMod.CtrlCmd | KeyCode.PageUp, KeyMod.CtrlCmd | KeyCode.BracketLeft],
		inTerminal,
	],
	['workbench.action.terminal.clear', 'Terminal: Clear', w => w.panel.clear()],
	[
		'workbench.action.terminal.paste',
		'Terminal: Paste into Active Terminal',
		w => w.pasteIntoTerminal(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyV],
		inTerminal,
	],
	[
		'workbench.action.terminal.copySelection',
		'Terminal: Copy Selection',
		w => w.copyTerminalSelection(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyC],
		inTerminalSelection,
	],
	// In VS Code this is the Windows shortcut. A classic terminal does not tell `Ctrl+Shift+C` apart, and without a selection the shell has
	// `Ctrl+C`.
	[
		'workbench.action.terminal.copyAndClearSelection',
		'Terminal: Copy and Clear Selection',
		w => {
			w.copyTerminalSelection();
			w.panel.clearSelection();
		},
		[KeyMod.CtrlCmd | KeyCode.KeyC],
		inTerminalSelection,
	],
	['workbench.action.terminal.clearSelection', undefined, w => w.panel.clearSelection(), [KeyCode.Escape], inTerminalSelection],
	['workbench.action.terminal.selectAll', 'Terminal: Select All', w => w.panel.selectAll()],
	[
		'workbench.action.terminal.scrollDownPage',
		undefined,
		w => w.panel.scrollPages(1),
		[KeyMod.Shift | KeyCode.PageDown, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
		inTerminal,
	],
	[
		'workbench.action.terminal.scrollUpPage',
		undefined,
		w => w.panel.scrollPages(-1),
		[KeyMod.Shift | KeyCode.PageUp, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft],
		inTerminal,
	],
	[
		'workbench.action.terminal.scrollDown',
		undefined,
		w => w.panel.scrollLines(1),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.DownArrow],
		inTerminal,
	],
	[
		'workbench.action.terminal.scrollUp',
		undefined,
		w => w.panel.scrollLines(-1),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.UpArrow],
		inTerminal,
	],
	['workbench.action.terminal.scrollToBottom', undefined, w => w.panel.scrollToEnd(1), [KeyMod.Shift | KeyCode.End], inTerminal],
	['workbench.action.terminal.scrollToTop', undefined, w => w.panel.scrollToEnd(-1), [KeyMod.Shift | KeyCode.Home], inTerminal],

	['workbench.action.findInFiles', 'Search: Find in Files', w => w.findInFiles(false), [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyF]],
	['workbench.action.replaceInFiles', 'Search: Replace in Files', w => w.findInFiles(true), [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyH]],
	[
		'filesExplorer.findInFolder',
		'Search: Find in Folder...',
		w => w.findInFolder(),
		[KeyMod.Shift | KeyMod.Alt | KeyCode.KeyF],
		inExplorer,
	],
	['search.action.focusNextSearchResult', 'Search: Focus Next Search Result', w => w.openSearchResult(1), [KeyCode.F4]],
	[
		'search.action.focusPreviousSearchResult',
		'Search: Focus Previous Search Result',
		w => w.openSearchResult(-1),
		[KeyMod.Shift | KeyCode.F4],
	],
	['search.action.focusSearchList', 'Search: Focus List', w => w.focusSearchResults()],
	['search.action.refreshSearchResults', 'Search: Refresh', w => w.search.search()],
	['search.action.clearSearchResults', 'Search: Clear Search Results', w => w.search.clear()],
	['search.action.collapseSearchResults', 'Search: Collapse All', w => w.search.setAllExpanded(false)],
	['search.action.expandSearchResults', 'Search: Expand All', w => w.search.setAllExpanded(true)],
	[
		'workbench.action.search.toggleQueryDetails',
		'Search: Toggle Query Details',
		w => w.search.toggleDetails(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyJ],
		inSearchView,
	],
	['toggleSearchCaseSensitive', undefined, w => w.search.toggle('matchCase'), [KeyMod.Alt | KeyCode.KeyC], inSearchView],
	['toggleSearchWholeWord', undefined, w => w.search.toggle('wholeWord'), [KeyMod.Alt | KeyCode.KeyW], inSearchView],
	['toggleSearchRegex', undefined, w => w.search.toggle('isRegex'), [KeyMod.Alt | KeyCode.KeyR], inSearchView],
	['toggleSearchPreserveCase', undefined, w => w.search.toggle('preserveCase'), [KeyMod.Alt | KeyCode.KeyP], inSearchView],
	[
		'closeReplaceInFilesWidget',
		undefined,
		w => w.search.toggleReplace(false),
		[KeyCode.Escape],
		ContextKeyExpr.and(inSearchView, SearchContext.ReplaceInputBoxFocusedKey),
	],
	[
		'search.action.cancel',
		undefined,
		w => w.search.cancel(),
		[KeyCode.Escape],
		ContextKeyExpr.and(inSearchView, SearchStateKey.isEqualTo(SearchUIState.Idle).negate()),
	],
	// Ordinary arrows, because the fields have one line, and macOS captures `Ctrl` with arrows.
	[
		'search.focus.nextInputBox',
		undefined,
		w => w.navigate(w.search.focusNextInput()),
		[KeyMod.CtrlCmd | KeyCode.DownArrow, KeyCode.DownArrow],
		SearchContext.InputBoxFocusedKey,
	],
	[
		'search.focus.previousInputBox',
		undefined,
		w => w.search.focusPreviousInput(),
		[KeyMod.CtrlCmd | KeyCode.UpArrow, KeyCode.UpArrow],
		ContextKeyExpr.and(SearchContext.InputBoxFocusedKey, SearchContext.SearchInputBoxFocusedKey.toNegated()),
	],
	[
		'search.action.focusSearchFromResults',
		undefined,
		w => w.search.focusPreviousInput(),
		[KeyMod.CtrlCmd | KeyCode.UpArrow, KeyCode.UpArrow],
		SearchContext.FirstMatchFocusKey,
	],
	['search.action.openResult', undefined, w => w.openSearchItem(true), [KeyCode.Enter], SearchContext.FileMatchOrMatchFocusKey],
	// An Apple keyboard has no separate Delete.
	[
		'search.action.remove',
		'Search: Dismiss',
		w => w.search.dismiss(),
		[KeyCode.Delete, KeyCode.Backspace],
		SearchContext.FileMatchOrMatchFocusKey,
	],
	[
		'search.action.copyMatch',
		undefined,
		w => w.copyText(w.search.focusedText),
		[KeyMod.CtrlCmd | KeyCode.KeyC],
		SearchContext.FileMatchOrMatchFocusKey,
	],
	[
		'search.action.copyPath',
		'Search: Copy Path',
		w => w.copyPath(w.search.focusedFile),
		[KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyC],
		SearchContext.FileFocusKey,
	],
	['search.action.copyAll', 'Search: Copy All', w => w.copyText(w.search.allText)],
	['search.action.revealInSideBar', 'Search: Reveal in Explorer View', w => w.navigate(w.revealInExplorer(w.search.focusedFile))],
	[
		'search.action.replace',
		'Search: Replace',
		w => w.replaceSearchItem(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Digit1],
		ContextKeyExpr.and(isReplaceActive, SearchContext.MatchFocusKey),
	],
	[
		'search.action.replaceAllInFile',
		undefined,
		w => w.replaceSearchItem(),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Digit1, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.Enter],
		ContextKeyExpr.and(isReplaceActive, SearchContext.FileFocusKey),
	],
	[
		'search.action.replaceAll',
		'Search: Replace All',
		w => w.search.replaceAll(),
		[KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.Enter],
		ContextKeyExpr.and(isReplaceActive, inSearchView),
	],

	['git.refresh', 'Git: Refresh', w => w.git.refresh()],
	['git.openChange', 'Git: Open Changes', w => w.openChange(), [KeyCode.Enter], inChangeList],
	['git.openFile', 'Git: Open File', w => w.openChangedFile()],
	// VS Code has these actions only under the mouse. Plus and minus work on the list of changes, where nothing is typed. Plus also
	// works without `Shift`.
	[
		'git.stage',
		'Git: Stage Changes',
		w => w.changeInGit('stage'),
		[KeyCode.Equal, KeyMod.Shift | KeyCode.Equal],
		ContextKeyExpr.or(inMergeGroup, inChangesGroup),
	],
	['git.unstage', 'Git: Unstage Changes', w => w.changeInGit('unstage'), [KeyCode.Minus], inStagedGroup],
	// An Apple keyboard has no separate Delete.
	['git.clean', 'Git: Discard Changes', w => w.changeInGit('discard'), [KeyCode.Delete, KeyCode.Backspace], inChangesGroup],
	['git.stageAll', 'Git: Stage All Changes', w => w.changeAllInGit('stage')],
	['git.unstageAll', 'Git: Unstage All Changes', w => w.changeAllInGit('unstage')],
	['git.cleanAll', 'Git: Discard All Changes', w => w.changeAllInGit('discard')],
	['git.commit', 'Git: Commit', w => w.commit({ scope: 'smart' })],
	['git.commitStaged', 'Git: Commit Staged', w => w.commit({ scope: 'staged' })],
	['git.commitAll', 'Git: Commit All', w => w.commit({ scope: 'all' })],
	['git.commitAmend', 'Git: Commit (Amend)', w => w.commit({ scope: 'smart', isAmend: true })],
	// The list next to the "Commit" button. VS Code pushes a commit through `git.commit` with an argument, and it does not have the other
	// three actions,
	// so these commands are ours. In the palette they would come before "Git: Push", and the force push also before the ordinary one.
	['git.commitAndPush', undefined, w => w.commitAndPush({ scope: 'smart' })],
	['git.commitToNewBranch', undefined, w => w.commit({ scope: 'smart', onNewBranch: true })],
	['git.commitAndForcePush', undefined, w => w.commitAndPush({ scope: 'smart' }, true)],
	['git.commitAmendAndForcePush', undefined, w => w.commitAndPush({ scope: 'smart', isAmend: true }, true)],
	['git.checkout', 'Git: Checkout to...', w => w.pickIn(() => w.branches.checkout())],
	['git.branch', 'Git: Create Branch...', (w, context) => w.createBranch(context)],
	['git.branchFrom', 'Git: Create Branch From...', w => w.pickIn(() => w.branches.create(true))],
	['git.deleteBranch', 'Git: Delete Branch...', w => w.pickIn(() => w.branches.delete())],
	['git.stashPopLatest', 'Git: Pop Latest Stash', w => w.branches.popStash()],
	['git.mergeAbort', 'Git: Abort Merge', w => w.branches.abort('merge')],
	['git.rebaseAbort', 'Git: Abort Rebase', w => w.branches.abort('rebase')],
	['git.cherryPickAbort', 'Git: Abort Cherry Pick', w => w.branches.abort('cherryPick')],
	// VS Code does not revert commits or reset a branch to them, so these commands are ours.
	['git.revertAbort', 'Git: Abort Revert', w => w.branches.abort('revert')],
	['git.graph.revert', 'Git: Revert Commit...', (w, context) => w.changeCommit(context, 'revert')],
	['git.graph.reset', 'Git: Reset to Commit...', (w, context) => w.changeCommit(context, 'reset')],
	['git.cherryPick', 'Git: Cherry Pick...', (w, context) => w.changeCommit(context, 'cherryPick')],
	['git.graph.cherryPick', undefined, (w, context) => w.changeCommit(context, 'cherryPick')],
	['git.graph.checkoutDetached', undefined, (w, context) => w.checkoutCommit(context)],
	['git.undoCommit', 'Git: Undo Last Commit', w => w.commits.undo()],
	['git.createTag', 'Git: Create Tag...', (w, context) => w.createTag(context)],
	['git.graph.compareRef', undefined, (w, context) => w.compareCommit(context)],
	['git.graph.compareWithRemote', undefined, (w, context) => w.compareCommitWithRemote(context)],
	['git.copyCommitId', undefined, (w, context) => w.copyCommit(context, 'id')],
	['git.copyCommitMessage', undefined, (w, context) => w.copyCommit(context, 'message')],
	// In VS Code the history has no shortcut. This one starts with `Ctrl+K`, so it works in every terminal.
	[
		'workbench.scm.history.focus',
		'Source Control: Focus on Graph View',
		w => w.showHistory(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyH)],
	],
	['workbench.scm.action.graph.pickHistoryItemRefs', 'Source Control: History Item Reference Picker', w => w.pickHistoryScope()],
	['workbench.scm.action.graph.openFile', undefined, w => w.openFileFromHistory()],
	['timeline.focus', 'Explorer: Focus on Timeline View', w => w.openTimeline()],
	['files.openTimeline', undefined, w => w.openTimeline()],
	// An Apple keyboard has no separate Delete.
	[
		'workbench.scm.action.graph.closeComparison',
		undefined,
		w => w.scm.history.closeComparison(),
		[KeyCode.Delete, KeyCode.Backspace],
		inComparison,
	],
	['git.fetch', 'Git: Fetch', w => w.remotes.fetch()],
	['git.pull', 'Git: Pull', w => w.remotes.pull()],
	['git.pullRebase', 'Git: Pull (Rebase)', w => w.remotes.pull('rebase')],
	['git.push', 'Git: Push', w => w.remotes.push()],
	['git.sync', 'Git: Sync', w => w.remotes.sync()],
	['git.publish', 'Git: Publish Branch...', w => w.remotes.publish()],
	[ACCEPT_COMMIT, undefined, w => w.commit({ scope: 'smart' }), [KeyMod.CtrlCmd | KeyCode.Enter], ContextKeyExpr.has('scmRepository')],
	// `F7` comes first, because on an Apple keyboard `Alt+F5` is four keys at once. In VS Code `F7` does the same in the change view.
	[
		'workbench.action.compareEditor.nextChange',
		'Go to Next Change',
		w => w.diffEditor?.goToDifference(1),
		[KeyCode.F7, KeyMod.Alt | KeyCode.F5],
		isInComparison,
	],
	[
		'workbench.action.compareEditor.previousChange',
		'Go to Previous Change',
		w => w.diffEditor?.goToDifference(-1),
		[KeyMod.Shift | KeyCode.F7, KeyMod.Alt | KeyMod.Shift | KeyCode.F5],
		isInComparison,
	],
	// In VS Code this command has no name in the palette, and without a mouse there is no other way to go to the other side.
	['workbench.action.compareEditor.focusOtherSide', 'View: Focus Other Side of Comparison', w => w.diffEditor?.focusOtherSide()],

	[
		'workbench.action.openGlobalKeybindings',
		'Preferences: Open Keyboard Shortcuts',
		w => w.openKeybindings(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyS)],
	],
	// Under this shortcut VS Code opens the settings screen, which does not exist here yet.
	[
		'workbench.action.openSettingsJson',
		'Preferences: Open User Settings (JSON)',
		w => w.openSettingsFile('user'),
		[KeyMod.CtrlCmd | KeyCode.Comma],
	],
	['workbench.action.openWorkspaceSettingsFile', 'Preferences: Open Workspace Settings (JSON)', w => w.openSettingsFile('project')],
	[
		'workbench.action.selectTheme',
		'Preferences: Color Theme',
		w => w.selectTheme(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyT)],
	],
	['workbench.action.toggleAutoSave', 'File: Toggle Auto Save', w => w.toggleAutoSave()],
	['workbench.action.openGlobalKeybindingsFile', 'Preferences: Open Keyboard Shortcuts (JSON)', w => w.openKeybindingsFile()],
	['keybindings.editor.defineKeybinding', undefined, w => w.keybindingsEditor?.define(false), [KeyCode.Enter], inKeybindingsList],
	[
		'keybindings.editor.addKeybinding',
		undefined,
		w => w.keybindingsEditor?.define(true),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyA)],
		inKeybindingsList,
	],
	[
		'keybindings.editor.defineWhenExpression',
		undefined,
		w => w.keybindingsEditor?.defineWhen(),
		[KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyCode.KeyE)],
		inKeybindingsList,
	],
	// An Apple keyboard has no separate Delete.
	[
		'keybindings.editor.removeKeybinding',
		undefined,
		w => w.keybindingsEditor?.remove(),
		[KeyCode.Delete, KeyCode.Backspace],
		inKeybindingsList,
	],
	['keybindings.editor.resetKeybinding', undefined, w => w.keybindingsEditor?.reset()],
	['keybindings.editor.showConflicts', undefined, w => w.keybindingsEditor?.showSame()],
	[
		'keybindings.editor.copyKeybindingEntry',
		undefined,
		w => w.keybindingsEditor?.copyEntry(),
		[KeyMod.CtrlCmd | KeyCode.KeyC],
		inKeybindingsList,
	],
	['keybindings.editor.copyCommandKeybindingEntry', undefined, w => w.keybindingsEditor?.copyCommand()],
	['keybindings.editor.copyCommandTitle', undefined, w => w.keybindingsEditor?.copyTitle()],
	[
		'keybindings.editor.searchKeybindings',
		undefined,
		w => w.keybindingsEditor?.focusSearch(),
		[KeyMod.CtrlCmd | KeyCode.KeyF],
		inKeybindings,
	],
	[
		'keybindings.editor.recordSearchKeys',
		undefined,
		w => w.keybindingsEditor?.toggleSearchRecording(),
		[KeyMod.Alt | KeyCode.KeyK],
		inKeybindingsSearch,
	],
	[
		'keybindings.editor.toggleSortByPrecedence',
		undefined,
		w => w.keybindingsEditor?.toggleSortByPrecedence(),
		[KeyMod.Alt | KeyCode.KeyP],
		inKeybindings,
	],
	// An ordinary arrow, because the field has one line, and macOS captures `Ctrl` with arrows.
	[
		'keybindings.editor.focusKeybindings',
		undefined,
		w => w.keybindingsEditor?.focusList(),
		[KeyMod.CtrlCmd | KeyCode.DownArrow, KeyCode.DownArrow],
		inKeybindingsSearch,
	],
	[
		'keybindings.editor.clearSearchResults',
		undefined,
		w => w.keybindingsEditor?.clearSearch(),
		[KeyCode.Escape],
		ContextKeyExpr.and(inKeybindingsSearch, CONTEXT_KEYBINDINGS_SEARCH_HAS_VALUE),
	],

	['list.focusDown', undefined, w => w.moveInList(1), [KeyCode.DownArrow], inList],
	['list.focusUp', undefined, w => w.moveInList(-1), [KeyCode.UpArrow], inList],
	['list.focusPageDown', undefined, w => w.list?.move(w.list.pageSize), PAGE_DOWN, inList],
	['list.focusPageUp', undefined, w => w.list?.move(-w.list.pageSize), PAGE_UP, inList],
	['list.focusFirst', undefined, w => w.list?.move(-Infinity), [KeyCode.Home], inList],
	['list.focusLast', undefined, w => w.list?.move(Infinity), [KeyCode.End], inList],
	['list.collapse', undefined, w => w.list?.collapseOrFocusParent(), [KeyCode.LeftArrow], inList],
	['list.expand', undefined, w => w.expandInList(), [KeyCode.RightArrow], inList],
	['list.select', undefined, w => w.openListItem(), [KeyCode.Enter], ContextKeyExpr.or(inExplorer, inHistory, inTimeline)],
	['list.toggleExpand', undefined, w => w.previewInList(), [KeyCode.Space], inList],

	['quickInput.next', undefined, w => w.moveInQuickInput(QuickPickFocus.Next), [KeyCode.DownArrow], inQuickInput],
	['quickInput.previous', undefined, w => w.moveInQuickInput(QuickPickFocus.Previous), [KeyCode.UpArrow], inQuickInput],
	['quickInput.pageNext', undefined, w => w.moveInQuickInput(QuickPickFocus.NextPage), PAGE_DOWN, inQuickInput],
	['quickInput.pagePrevious', undefined, w => w.moveInQuickInput(QuickPickFocus.PreviousPage), PAGE_UP, inQuickInput],
	['quickInput.first', undefined, w => w.moveInQuickInput(QuickPickFocus.First), [KeyMod.CtrlCmd | KeyCode.Home], inQuickInput],
	['quickInput.last', undefined, w => w.moveInQuickInput(QuickPickFocus.Last), [KeyMod.CtrlCmd | KeyCode.End], inQuickInput],
	['quickInput.accept', undefined, w => w.acceptQuickInput(), [KeyCode.Enter], inQuickInput],
	['workbench.action.closeQuickOpen', undefined, w => w.closeQuickInput(), [KeyCode.Escape], inQuickInput],
	[
		'workbench.action.quickOpenNavigateNextInFilePicker',
		undefined,
		w => w.moveInQuickInput(QuickPickFocus.Next),
		[KeyMod.CtrlCmd | KeyCode.KeyP, KeyMod.CtrlCmd | KeyCode.KeyE],
		inFilePicker,
	],
	[
		'workbench.action.quickOpenNavigatePreviousInFilePicker',
		undefined,
		w => w.moveInQuickInput(QuickPickFocus.Previous),
		[KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyP, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE],
		inFilePicker,
	],
];

/**
 * These commands are not in the palette unless what they abort is in progress. Conditions and names are from VS Code, except for the last
 * one.
 */
const PALETTE_CONDITIONS: Readonly<Record<string, ContextKeyExpression>> = {
	'workbench.action.openWorkspaceSettingsFile': MenuContext.hasFolder,
	'git.mergeAbort': ContextKeyExpr.has('gitMergeInProgress'),
	'git.rebaseAbort': ContextKeyExpr.has('gitRebaseInProgress'),
	'git.cherryPickAbort': ContextKeyExpr.has('gitCherryPickInProgress'),
	'git.revertAbort': ContextKeyExpr.has('gitRevertInProgress'),
};

const ADD_NEXT_OCCURRENCE = 'editor.action.addSelectionToNextFindMatch';

/** Extra shortcuts that work only in one place of the window. */
const LOCAL_KEYS: readonly (readonly [id: string, primary: number, when: ContextKeyExpression])[] = [
	// In the search view this shortcut shows the fields with file patterns.
	['workbench.action.terminal.new', KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyJ, inSearchView.toNegated()],
	['copyFilePath', KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyMod.Alt | KeyCode.KeyC), EditorContextKeys.focus],
	[
		'copyRelativeFilePath',
		KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyMod.CtrlCmd | KeyMod.Shift | KeyMod.Alt | KeyCode.KeyC),
		EditorContextKeys.focus,
	],
	// Instead of `Ctrl+D`, which deletes a line here.
	[ADD_NEXT_OCCURRENCE, KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyD), EditorContextKeys.focus],
];

/** Our shortcuts for VS Code editor commands. They work only in a file, not in text fields. */
const EDITOR_KEYS = [
	// Pages for keyboards without PageUp and PageDown, instead of folding and unfolding code.
	['cursorPageUp', KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft],
	['cursorPageDown', KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
	// In VS Code it selects the next occurrence. `Ctrl+Shift+K` for deleting a line does not arrive from classic terminals.
	['editor.action.deleteLines', KeyMod.CtrlCmd | KeyCode.KeyD],
] as const;

/** The letters of the menus on the bar. The shortcut is an extra one, so that lists still show `F10` next to the menu command. */
const MENU_KEYS = [
	['Edit', KeyMod.Alt | KeyCode.KeyE],
	['Selection', KeyMod.Alt | KeyCode.KeyS],
] as const;

/** Higher than going to the editor of the active tab, which VS Code does when no editor has the focus. */
const SELECT_ALL_PRIORITY = 1;

/**
 * These commands work in the terminal instead of going to the shell. The list is from VS Code; there the system handles quitting the
 * program.
 */
export const COMMANDS_SKIPPING_SHELL: ReadonlySet<string> = new Set([...DEFAULT_COMMANDS_TO_SKIP_SHELL, 'workbench.action.quit']);

export function registerWorkbenchCommands(workbench: Workbench): void {
	registerFileMenu();
	registerEditMenu();
	registerSelectionMenu();
	registerContextMenus();
	for (const [id, title, run, keys = [], when] of COMMANDS) {
		CommandsRegistry.registerCommand(id, (_services, context: unknown) => run(workbench, context));
		if (title) {
			MenuRegistry.appendMenuItem(MenuId.CommandPalette, { command: { id, title }, when: PALETTE_CONDITIONS[id] });
		}
		const [primary = 0, ...secondary] = keys;
		KeybindingsRegistry.registerKeybindingRule({ id, weight: KeybindingWeight.WorkbenchContrib, when, primary, secondary });
	}
	SelectAllCommand.addImplementation(
		SELECT_ALL_PRIORITY,
		'terminal',
		() => {
			workbench.panel.selectAll();
			return true;
		},
		inTerminal,
	);
	for (const [name, key] of MENU_KEYS) {
		KeybindingsRegistry.registerKeybindingRule({
			id: FOCUS_MENU_BAR,
			weight: KeybindingWeight.WorkbenchContrib,
			secondary: [key],
			args: name,
		});
	}
	// A minus removes a default shortcut, as in `keybindings.json`. Here `Ctrl+D` deletes a line, so the menu and the palette must not
	// show it next to selecting the next occurrence.
	KeybindingsRegistry.registerKeybindingRule({
		id: `-${ADD_NEXT_OCCURRENCE}`,
		weight: KeybindingWeight.WorkbenchContrib,
		primary: KeyMod.CtrlCmd | KeyCode.KeyD,
	});
	for (const [id, primary, when] of LOCAL_KEYS) {
		KeybindingsRegistry.registerKeybindingRule({ id, weight: KeybindingWeight.WorkbenchContrib, when, primary });
	}
	for (const [id, primary] of EDITOR_KEYS) {
		KeybindingsRegistry.registerKeybindingRule({
			id,
			weight: KeybindingWeight.WorkbenchContrib + 1,
			when: EditorContextKeys.editorTextFocus,
			primary,
		});
	}
}
