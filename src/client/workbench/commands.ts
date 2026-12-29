import { KeybindingsRegistry, KeybindingWeight, KeyChord, KeyCode, KeyMod, MenuId, MenuRegistry } from '../../upstream/commands.js';
import { CommandsRegistry, ContextKeyExpr, EditorContextKeys, type ContextKeyExpression } from '../../upstream/editor.js';
import { QuickPickFocus } from '../../upstream/quickInput.js';
import type { Workbench } from './workbench.js';

export const COMMAND_PALETTE_PREFIX = '>';

const inExplorer = ContextKeyExpr.has('filesExplorerFocus'),
	inTextInput = EditorContextKeys.textInputFocus,
	inQuickInput = ContextKeyExpr.has('inQuickOpen'),
	inFilePicker = ContextKeyExpr.and(inQuickInput, ContextKeyExpr.has('inFilesPicker'));
const digit = (index: number): number => KeyMod.Alt | (KeyCode.Digit0 + index);
const PAGE_DOWN = [KeyCode.PageDown, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketRight],
	PAGE_UP = [KeyCode.PageUp, KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.BracketLeft];

type Definition = readonly [
	id: string,
	/** Nazwa w palecie poleceń; bez niej polecenie jest dostępne tylko przez skrót. */
	title: string | undefined,
	run: (workbench: Workbench) => unknown,
	keys?: readonly number[],
	when?: ContextKeyExpression,
];

/** Polecenia okna. Identyfikatory, nazwy i skróty są z VS Code; odstępstwa opisuje `docs/differences.md`. */
const COMMANDS: readonly Definition[] = [
	['workbench.action.files.save', 'File: Save', w => w.save(), [KeyMod.CtrlCmd | KeyCode.KeyS]],
	['workbench.action.files.saveAll', 'File: Save All', w => w.saveAll(), [KeyChord(KeyMod.CtrlCmd | KeyCode.KeyK, KeyCode.KeyS)]],
	['workbench.action.files.revert', 'File: Revert File', w => w.revert()],
	[
		'workbench.action.closeActiveEditor',
		'View: Close Editor',
		w => w.closeEditor(),
		[KeyMod.CtrlCmd | KeyCode.KeyW, KeyMod.CtrlCmd | KeyCode.F4],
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
	// Jak w VS Code, z eksploratora ten sam skrót wraca do edytora.
	['workbench.view.explorer', 'View: Show Explorer', w => w.focusOtherPart(), [KeyMod.CtrlCmd | KeyMod.Shift | KeyCode.KeyE]],
	['workbench.action.focusSideBar', 'View: Focus into Primary Side Bar', w => w.focusExplorer(), [KeyMod.CtrlCmd | KeyCode.Digit0]],
	['workbench.action.focusActiveEditorGroup', 'View: Focus Active Editor Group', w => w.focusEditor()],
	['workbench.action.focusFirstEditorGroup', 'View: Focus First Editor Group', w => w.focusEditor(), [KeyMod.CtrlCmd | KeyCode.Digit1]],
	['workbench.action.focusNextPart', 'View: Focus Next Part', w => w.focusOtherPart(), [KeyCode.F6]],
	['workbench.action.focusPreviousPart', 'View: Focus Previous Part', w => w.focusOtherPart(), [KeyMod.Shift | KeyCode.F6]],
	['workbench.action.quit', undefined, w => w.quit(), [KeyMod.CtrlCmd | KeyCode.KeyQ]],
	['notifications.hideToasts', undefined, w => w.hideNotification(), [KeyCode.Escape], ContextKeyExpr.has('notificationToastsVisible')],

	// `F1` jest pierwszy, bo `Ctrl+Shift+P` dociera tylko z terminali z rozszerzonymi klawiszami, a listy pokazują pierwszy skrót.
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

	['list.focusDown', undefined, w => w.explorer?.move(1), [KeyCode.DownArrow], inExplorer],
	['list.focusUp', undefined, w => w.explorer?.move(-1), [KeyCode.UpArrow], inExplorer],
	['list.focusPageDown', undefined, w => w.explorer?.move(w.explorerRows), PAGE_DOWN, inExplorer],
	['list.focusPageUp', undefined, w => w.explorer?.move(-w.explorerRows), PAGE_UP, inExplorer],
	['list.focusFirst', undefined, w => w.explorer?.move(-Infinity), [KeyCode.Home], inExplorer],
	['list.focusLast', undefined, w => w.explorer?.move(Infinity), [KeyCode.End], inExplorer],
	['list.collapse', undefined, w => w.explorer?.collapseOrFocusParent(), [KeyCode.LeftArrow], inExplorer],
	['list.expand', undefined, w => w.expandFocused(), [KeyCode.RightArrow], inExplorer],
	['list.select', undefined, w => w.openFocused(true), [KeyCode.Enter], inExplorer],
	['list.toggleExpand', undefined, w => w.openFocused(false), [KeyCode.Space], inExplorer],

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

/** Skróty stron dla klawiatur bez PageUp i PageDown. Zastępują zwijanie i rozwijanie kodu z VS Code. */
const PAGE_KEYS = [
	['cursorPageUp', KeyCode.BracketLeft],
	['cursorPageDown', KeyCode.BracketRight],
] as const;

export function registerWorkbenchCommands(workbench: Workbench): void {
	for (const [id, title, run, keys = [], when] of COMMANDS) {
		CommandsRegistry.registerCommand(id, () => run(workbench));
		if (title) {
			MenuRegistry.appendMenuItem(MenuId.CommandPalette, { command: { id, title } });
		}
		const [primary = 0, ...secondary] = keys;
		KeybindingsRegistry.registerKeybindingRule({ id, weight: KeybindingWeight.WorkbenchContrib, when, primary, secondary });
	}
	for (const [id, key] of PAGE_KEYS) {
		KeybindingsRegistry.registerKeybindingRule({
			id,
			weight: KeybindingWeight.WorkbenchContrib + 1,
			when: EditorContextKeys.editorTextFocus,
			primary: KeyMod.CtrlCmd | KeyMod.Shift | key,
		});
	}
}
