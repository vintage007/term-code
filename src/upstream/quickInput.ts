export { raceTimeout } from 'vs/base/common/async.js';
export { CancellationToken } from 'vs/base/common/cancellation.js';
export { matchesFuzzy, type IMatch } from 'vs/base/common/filters.js';
export {
	createItemsByFuzzyScoreComparator,
	prepareQuery,
	scoreItemFuzzy,
	type FuzzyScorerCache,
	type IPreparedQuery,
} from 'vs/base/common/fuzzyScorer.js';
export type { DisposableStore } from 'vs/base/common/lifecycle.js';
export { ResourceMap, ResourceSet } from 'vs/base/common/map.js';
export type { IRange } from 'vs/editor/common/core/range.js';
export { AbstractEditorCommandsQuickAccessProvider } from 'vs/editor/contrib/quickAccess/browser/commandsQuickAccess.js';
export { MenuId } from 'vs/platform/actions/common/actions.js';
export { getEnabledMenuItems } from 'vs/platform/actions/common/menuService.js';
export type { ICommandService } from 'vs/platform/commands/common/commands.js';
export type { IDialogService } from 'vs/platform/dialogs/common/dialogs.js';
export type { IKeybindingService } from 'vs/platform/keybinding/common/keybinding.js';
export type { ICommandQuickPick } from 'vs/platform/quickinput/browser/commandsQuickAccess.js';
export {
	PickerQuickAccessProvider,
	type FastAndSlowPicks,
	type IPickerQuickAccessItem,
	type Picks,
} from 'vs/platform/quickinput/browser/pickerQuickAccess.js';
export { QuickAccessController } from 'vs/platform/quickinput/browser/quickAccess.js';
export {
	Extensions as QuickAccessExtensions,
	type IQuickAccessProvider,
	type IQuickAccessProviderDescriptor,
	type IQuickAccessRegistry,
} from 'vs/platform/quickinput/common/quickAccess.js';
export {
	ItemActivation,
	NO_KEY_MODS,
	QuickInputHideReason,
	QuickInputType,
	quickPickItemScorerAccessor,
	QuickPickFocus,
	QuickPickItemScorerAccessor,
	type IInputBox,
	type IPickOptions,
	type IQuickInputHideEvent,
	type IQuickInputService,
	type IQuickPick,
	type IQuickPickDidAcceptEvent,
	type IQuickPickItem,
	type IQuickPickSeparator,
	type IQuickPickWillAcceptEvent,
	type QuickPickInput,
} from 'vs/platform/quickinput/common/quickInput.js';
export { Registry } from 'vs/platform/registry/common/platform.js';
export { FileQueryCacheState } from 'vs/workbench/contrib/search/common/cacheState.js';
export { extractRangeFromFilter } from 'vs/workbench/contrib/search/common/search.js';
export { QueryType, type IFileQuery } from 'vs/workbench/services/search/common/search.js';
