import { MenuId } from '../../upstream/commands.js';
import { ContextKeyExpr } from '../../upstream/editor.js';
import { registerMenu } from './fileMenu.js';

export const TOGGLE_MULTI_CURSOR_MODIFIER = 'workbench.action.toggleMultiCursorModifier';

const modifierIs = (value: 'alt' | 'ctrlCmd') => ContextKeyExpr.equals('config.editor.multiCursorModifier', value);

/**
 * Menu „Selection”. Prawie wszystkie pozycje rejestruje w nim sam VS Code razem ze swoimi poleceniami
 * (`src/upstream/commands.ts`). Tu jest tylko zamiana klawisza, z którym kliknięcie dodaje kursor: moduł VS Code
 * (`toggleMultiCursorModifier.ts`) wymaga cyklu życia okna, a na Macu mówi o `Cmd`, którego terminal nie przekazuje.
 */
export function registerSelectionMenu(): void {
	registerMenu(MenuId.MenubarSelectionMenu, {
		'4_config': [
			[TOGGLE_MULTI_CURSOR_MODIFIER, 'Switch to Alt+Click for Multi-Cursor', undefined, modifierIs('ctrlCmd')],
			[TOGGLE_MULTI_CURSOR_MODIFIER, 'Switch to Ctrl+Click for Multi-Cursor', undefined, modifierIs('alt')],
		],
	});
}
