/** Loading these modules registers the VS Code editor commands together with their default shortcuts. */
import 'vs/editor/browser/coreCommands.js';
import 'vs/editor/contrib/comment/browser/comment.js';
import 'vs/editor/contrib/find/browser/findController.js';
import 'vs/editor/contrib/indentation/browser/indentation.js';
import 'vs/editor/contrib/linesOperations/browser/linesOperations.js';
import 'vs/editor/contrib/multicursor/browser/multicursor.js';
import 'vs/editor/contrib/smartSelect/browser/smartSelect.js';
import 'vs/editor/contrib/wordOperations/browser/wordOperations.js';
import 'vs/editor/contrib/wordPartOperations/browser/wordPartOperations.js';
import 'vs/workbench/contrib/codeEditor/browser/toggleColumnSelection.js';

export { NavigationCommandRevealType } from 'vs/editor/browser/coreCommands.js';
export { SelectAllCommand } from 'vs/editor/browser/editorExtensions.js';
/** What a click and a drag do. The module does not use the DOM; `EditorMouse` gives the pointer position. */
export { ViewController } from 'vs/editor/browser/view/viewController.js';
export { CommonFindController, FindStartFocusAction, getSelectionSearchString } from 'vs/editor/contrib/find/browser/findController.js';
export { MenuId, MenuRegistry, type MenuItemAction, type SubmenuItemAction } from 'vs/platform/actions/common/actions.js';
export { MenuService } from 'vs/platform/actions/common/menuService.js';
export { KeyCode, KeyCodeUtils, KeyMod, KeyChord } from 'vs/base/common/keyCodes.js';
export { decodeKeybinding, KeyCodeChord, type Keybinding, type ResolvedKeybinding } from 'vs/base/common/keybindings.js';
export { OperatingSystem } from 'vs/base/common/platform.js';
export { DEFAULT_COMMANDS_TO_SKIP_SHELL } from 'vs/workbench/contrib/terminal/common/terminal.js';
export { KeybindingResolver, ResultKind } from 'vs/platform/keybinding/common/keybindingResolver.js';
export { KeybindingsRegistry, KeybindingWeight } from 'vs/platform/keybinding/common/keybindingsRegistry.js';
export { ResolvedKeybindingItem } from 'vs/platform/keybinding/common/resolvedKeybindingItem.js';
export { USLayoutResolvedKeybinding } from 'vs/platform/keybinding/common/usLayoutResolvedKeybinding.js';
