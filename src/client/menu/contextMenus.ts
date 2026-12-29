import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr } from '../../upstream/editor.js';
import { MenuContext, registerMenu } from './fileMenu.js';

/**
 * Menu pod prawym przyciskiem myszy: nazwy, grupy i kolejność są z VS Code (`fileActions.contribution.ts`, `clipboard.ts`,
 * `terminalMenus.ts`). Każda pozycja ma też skrót albo jest w palecie poleceń.
 */
export function registerContextMenus(): void {
	registerMenu(MenuId.ExplorerContext, {
		navigation: [
			['explorer.newFile', 'New File...'],
			['explorer.newFolder', 'New Folder...'],
		],
		'4_search': [['filesExplorer.findInFolder', 'Find in Folder...']],
		'5_cutcopypaste': [
			['filesExplorer.cut', 'Cut', MenuContext.hasSelectedItem],
			['filesExplorer.copy', 'Copy', MenuContext.hasSelectedItem],
			['filesExplorer.paste', 'Paste', MenuContext.canPasteFile],
		],
		'7_modification': [
			['renameFile', 'Rename...', MenuContext.hasSelectedItem],
			['deleteFile', 'Delete Permanently', MenuContext.hasSelectedItem],
		],
	});
	registerMenu(MenuId.EditorContext, {
		'9_cutcopypaste': [
			['editor.action.clipboardCutAction', 'Cut'],
			['editor.action.clipboardCopyAction', 'Copy'],
			['editor.action.clipboardPasteAction', 'Paste'],
		],
		z_commands: [['workbench.action.showCommands', 'Command Palette...']],
	});
	registerMenu(MenuId.TerminalInstanceContext, {
		'3_edit': [
			['workbench.action.terminal.copySelection', 'Copy', ContextKeyExpr.has('terminalTextSelected')],
			['workbench.action.terminal.paste', 'Paste'],
			['workbench.action.terminal.selectAll', 'Select All'],
		],
		'5_clear': [['workbench.action.terminal.clear', 'Clear']],
		'7_kill': [['workbench.action.terminal.kill', 'Kill Terminal']],
	});
}
