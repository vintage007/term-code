import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr } from '../../upstream/editor.js';
import { registerMenu } from './fileMenu.js';

export const TOGGLE_MULTI_CURSOR_MODIFIER = 'workbench.action.toggleMultiCursorModifier';

const modifierIs = (value: 'alt' | 'ctrlCmd') => ContextKeyExpr.equals('config.editor.multiCursorModifier', value);

/**
 * The "Selection" menu. VS Code itself registers almost all items in it together with its commands (`src/upstream/commands.ts`). Here is
 * only the switch of the key that makes a click add a cursor: the VS Code module (`toggleMultiCursorModifier.ts`) needs the window's life
 * cycle, and on a Mac it mentions `Cmd`, which the terminal does not pass on.
 */
export function registerSelectionMenu(): void {
	registerMenu(MenuId.MenubarSelectionMenu, {
		'4_config': [
			[TOGGLE_MULTI_CURSOR_MODIFIER, 'Switch to Alt+Click for Multi-Cursor', undefined, modifierIs('ctrlCmd')],
			[TOGGLE_MULTI_CURSOR_MODIFIER, 'Switch to Ctrl+Click for Multi-Cursor', undefined, modifierIs('alt')],
		],
	});
}
