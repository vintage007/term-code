import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr, EditorContextKeys } from '../../upstream/editor.js';
import { CONTEXT_KEYBINDING_FOCUS as inKeybindingsList } from '../../upstream/keybindings.js';
import { SearchContext } from '../../upstream/textSearch.js';
import { MenuContext, registerMenu } from './fileMenu.js';

const { inExplorer, inTerminal } = MenuContext,
	inSearchResults = SearchContext.FileMatchOrMatchFocusKey,
	inText = EditorContextKeys.textInputFocus;

/**
 * Menu „Edit”. „Undo”, „Redo”, „Find”, „Replace” i oba „Toggle Comment” rejestruje w nim sam VS Code razem ze swoimi
 * poleceniami, a tu są pozostałe pozycje, z nazwami, literami i grupami z VS Code (`clipboard.ts`, `searchActions*.ts`).
 *
 * VS Code ma po jednym „Cut”, „Copy” i „Paste”, bo resztę załatwia przeglądarka. Tu eksplorator, terminal i listy mają
 * osobne polecenia, więc widać to, które dotyczy miejsca z fokusem.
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
