/** The user's shortcuts: the `keybindings.json` format, editing it and the list of shortcuts. */
export { RunOnceScheduler } from 'vs/base/common/async.js';
export { parse as parseJson, type ParseError } from 'vs/base/common/json.js';
export { getParseErrorMessage } from 'vs/base/common/jsonErrorMessages.js';
export { KeybindingParser } from 'vs/base/common/keybindingParser.js';
export { validateWhenClauses } from 'vs/platform/contextkey/common/contextkey.js';
export { FileOperation } from 'vs/platform/files/common/files.js';
export type { IKeybindingService } from 'vs/platform/keybinding/common/keybinding.js';
export {
	CONTEXT_KEYBINDING_FOCUS,
	CONTEXT_KEYBINDINGS_EDITOR,
	CONTEXT_KEYBINDINGS_SEARCH_FOCUS,
	CONTEXT_KEYBINDINGS_SEARCH_HAS_VALUE,
} from 'vs/workbench/contrib/preferences/common/preferences.js';
export type { IExtensionService } from 'vs/workbench/services/extensions/common/extensions.js';
export { KeybindingsEditingService } from 'vs/workbench/services/keybinding/common/keybindingEditing.js';
export { KeybindingIO, type IUserKeybindingItem } from 'vs/workbench/services/keybinding/common/keybindingIO.js';
export { KeybindingsEditorModel } from 'vs/workbench/services/preferences/browser/keybindingsEditorModel.js';
export type { IKeybindingItemEntry } from 'vs/workbench/services/preferences/common/preferences.js';
export type { ITextFileService } from 'vs/workbench/services/textfile/common/textfiles.js';
export type { ITextModelService } from 'vs/editor/common/services/resolverService.js';
export type { IUserDataProfileService } from 'vs/workbench/services/userDataProfile/common/userDataProfile.js';
