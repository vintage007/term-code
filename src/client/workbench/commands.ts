import { KeybindingsRegistry, KeybindingWeight, KeyChord, KeyCode, KeyMod } from '../../upstream/commands.js';
import { CommandsRegistry, ContextKeyExpr, EditorContextKeys, type ContextKeyExpression } from '../../upstream/editor.js';
import type { Workbench } from './workbench.js';

const inExplorer = ContextKeyExpr.has('filesExplorerFocus'),
	inEditor = EditorContextKeys.editorTextFocus;
const digit = (index: number): number => KeyMod.Alt | (KeyCode.Digit0 + index);

type Definition = readonly [id: string, run: (workbench: Workbench) => unknown, keys?: readonly number[], when?: ContextKeyExpression];

/** Polecenia okna. Identyfikatory i skróty są z VS Code; odstępstwa opisuje `docs/differences.md`. */
const COMMANDS: readonly Definition[] = [
	['workbench.action.files.save', w => w.save(), [KeyMod.CtrlCmd | KeyCode.KeyS]],
	['workbench.action.files.saveAll', w => w.saveAll(), [KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyS)]],
	['workbench.action.files.revert', w => w.revert()],
	['workbench.action.closeActiveEditor', w => w.closeEditor(), [KeyMod.CtrlCmd | KeyCode.KeyW, KeyMod.CtrlCmd | KeyCode.F4]],
	['workbench.action.nextEditor', w => w.switchEditor(1), [KeyMod.CtrlCmd | KeyCode.PageDown, KeyMod.CtrlCmd | KeyCode.BracketRight]],
	['workbench.action.previousEditor', w => w.switchEditor(-1), [KeyMod.CtrlCmd | KeyCode.PageUp]],
	...Array.from({ length: 9 }, (_, i): Definition => [
		`workbench.action.openEditorAtIndex${i + 1}`,
		w => w.openEditorAt(i),
		[digit(i + 1)],
	]),
	['workbench.action.toggleSidebarVisibility', w => w.toggleSideBar(), [KeyMod.CtrlCmd | KeyCode.KeyB]],
	['workbench.view.explorer', w => w.focusExplorer(), [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE]],
	['workbench.action.focusActiveEditorGroup', w => w.focusEditor()],
	['workbench.action.focusFirstEditorGroup', w => w.focusEditor(), [KeyMod.CtrlCmd | KeyCode.Digit1]],
	['workbench.action.focusNextPart', w => w.focusOtherPart(), [KeyCode.F6]],
	['workbench.action.focusPreviousPart', w => w.focusOtherPart(), [KeyMod.Shift | KeyCode.F6]],
	['workbench.action.quit', w => w.quit(), [KeyMod.CtrlCmd | KeyCode.KeyQ]],
	['notifications.hideToasts', w => w.hideNotification(), [KeyCode.Escape], ContextKeyExpr.has('notificationToastsVisible')],

	['editor.action.clipboardCopyAction', w => w.copy(), [KeyMod.CtrlCmd | KeyCode.KeyC], inEditor],
	['editor.action.clipboardCutAction', w => w.cut(), [KeyMod.CtrlCmd | KeyCode.KeyX], inEditor],
	['editor.action.clipboardPasteAction', w => w.paste(), [KeyMod.CtrlCmd | KeyCode.KeyV], inEditor],

	['list.focusDown', w => w.explorer?.move(1), [KeyCode.DownArrow], inExplorer],
	['list.focusUp', w => w.explorer?.move(-1), [KeyCode.UpArrow], inExplorer],
	[
		'list.focusPageDown',
		w => w.explorer?.move(w.explorerRows),
		[KeyCode.PageDown, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
		inExplorer,
	],
	[
		'list.focusPageUp',
		w => w.explorer?.move(-w.explorerRows),
		[KeyCode.PageUp, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft],
		inExplorer,
	],
	['list.focusFirst', w => w.explorer?.move(-Infinity), [KeyCode.Home], inExplorer],
	['list.focusLast', w => w.explorer?.move(Infinity), [KeyCode.End], inExplorer],
	['list.collapse', w => w.explorer?.collapseOrFocusParent(), [KeyCode.LeftArrow], inExplorer],
	['list.expand', w => w.expandFocused(), [KeyCode.RightArrow], inExplorer],
	['list.select', w => w.openFocused(true), [KeyCode.Enter], inExplorer],
	['list.toggleExpand', w => w.openFocused(false), [KeyCode.Space], inExplorer],
];

/** Skróty stron dla klawiatur bez PageUp i PageDown. Zastępują zwijanie i rozwijanie kodu z VS Code. */
const PAGE_KEYS = [
	['cursorPageUp', KeyCode.BracketLeft],
	['cursorPageDown', KeyCode.BracketRight],
] as const;

export function registerWorkbenchCommands(workbench: Workbench): void {
	for (const [id, run, keys = [], when] of COMMANDS) {
		CommandsRegistry.registerCommand(id, () => run(workbench));
		const [primary = 0, ...secondary] = keys;
		KeybindingsRegistry.registerKeybindingRule({ id, weight: KeybindingWeight.WorkbenchContrib, when, primary, secondary });
	}
	for (const [id, key] of PAGE_KEYS) {
		KeybindingsRegistry.registerKeybindingRule({
			id,
			weight: KeybindingWeight.WorkbenchContrib + 1,
			when: EditorContextKeys.textInputFocus,
			primary: KeyMod.CtrlCmd | KeyMod.Shift | key,
		});
	}
}
