import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr, EditorContextKeys } from '../../upstream/editor.js';
import { CONTEXT_KEYBINDING_FOCUS as inKeybindingsList } from '../../upstream/keybindings.js';
import { SearchContext } from '../../upstream/textSearch.js';
import { MenuContext, registerMenu } from './fileMenu.js';

const { inExplorer, inTerminal } = MenuContext,
	inSearchResults = SearchContext.FileMatchOrMatchFocusKey,
	inText = EditorContextKeys.textInputFocus;

/**
 * The "Edit" menu. VS Code itself registers "Undo", "Redo", "Find", "Replace" and both "Toggle Comment" items in it together with its
 * commands, and here are the other items, with names, letters and groups from VS Code (`clipboard.ts`, `searchActions*.ts`).
 *
 * VS Code has a single "Cut", "Copy" and "Paste" each, because the browser handles the rest. Here the Explorer, terminal and lists have
 * separate commands, so the one that concerns the place with the focus is shown.
 */
export function registerEditMenu(): void {
	registerMenu(MenuId.MenubarEditMenu, {
		'2_ccp': [
			['editor.action.clipboardCutAction', 'Cu&&t', inText, inExplorer.negate()],
			['filesExplorer.cut', 'Cu&&t', MenuContext.hasSelectedItem, inExplorer],
			[
				'editor.action.clipboardCopyAction',
				'&&Copy',
				inText,
				ContextKeyExpr.and(inExplorer.negate(), inTerminal.negate(), inSearchResults.negate(), inKeybindingsList.negate()),
			],
			['filesExplorer.copy', '&&Copy', MenuContext.hasSelectedItem, inExplorer],
			['workbench.action.terminal.copySelection', '&&Copy', MenuContext.hasTerminalSelection, inTerminal],
			['search.action.copyMatch', '&&Copy', undefined, inSearchResults],
			['keybindings.editor.copyKeybindingEntry', '&&Copy', undefined, inKeybindingsList],
			['editor.action.clipboardPasteAction', '&&Paste', inText, ContextKeyExpr.and(inExplorer.negate(), inTerminal.negate())],
			['filesExplorer.paste', '&&Paste', MenuContext.canPasteFile, inExplorer],
			['workbench.action.terminal.paste', '&&Paste', undefined, inTerminal],
		],
		'4_find_global': [
			['workbench.action.findInFiles', 'Find &&in Files'],
			['workbench.action.replaceInFiles', 'Replace in Files'],
		],
	});
}
