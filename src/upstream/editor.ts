export { Color } from 'vs/base/common/color.js';
export { isCancellationError } from 'vs/base/common/errors.js';
export { Event, Emitter } from 'vs/base/common/event.js';
export { Disposable, DisposableStore, MutableDisposable, toDisposable, type IDisposable } from 'vs/base/common/lifecycle.js';
export { URI } from 'vs/base/common/uri.js';
export type { ICodeEditor } from 'vs/editor/browser/editorBrowser.js';
export { EditorExtensionsRegistry } from 'vs/editor/browser/editorExtensions.js';
export { ICodeEditorService } from 'vs/editor/browser/services/codeEditorService.js';
export type { IEditorConfiguration } from 'vs/editor/common/config/editorConfiguration.js';
export {
	ComputeOptionsMemory,
	ConfigurationChangedEvent,
	EditorOption,
	editorOptionsRegistry,
	RenderLineNumbersType,
	type FindComputedEditorOptionValueById,
	type IComputedEditorOptions,
	type IEditorOptions,
	type IEnvironmentalOptions,
} from 'vs/editor/common/config/editorOptions.js';
export { FontInfo } from 'vs/editor/common/config/fontInfo.js';
export { Position } from 'vs/editor/common/core/position.js';
export { Range } from 'vs/editor/common/core/range.js';
export { Selection } from 'vs/editor/common/core/selection.js';
export { WordOperations } from 'vs/editor/common/cursor/cursorWordOperations.js';
export { CursorChangeReason, type ICursorPositionChangedEvent, type ICursorSelectionChangedEvent } from 'vs/editor/common/cursorEvents.js';
export { InternalEditorAction } from 'vs/editor/common/editorAction.js';
export { CursorState } from 'vs/editor/common/cursorCommon.js';
export { Handler, ScrollType, type ICommand, type IEditorAction, type IEditorContribution } from 'vs/editor/common/editorCommon.js';
export { EditorContextKeys } from 'vs/editor/common/editorContextKeys.js';
export { StandardTokenType } from 'vs/editor/common/encodedTokenAttributes.js';
export { TokenizationRegistry } from 'vs/editor/common/languages.js';
export { ILanguageService, type ILanguageSelection } from 'vs/editor/common/languages/language.js';
export { ILanguageConfigurationService, LanguageConfigurationService } from 'vs/editor/common/languages/languageConfigurationRegistry.js';
export { ModesRegistry, PLAINTEXT_LANGUAGE_ID } from 'vs/editor/common/languages/modesRegistry.js';
export {
	EndOfLinePreference,
	type IIdentifiedSingleEditOperation,
	type ICursorStateComputer,
	type IModelDecorationsChangeAccessor,
	type ITextModelCreationOptions,
} from 'vs/editor/common/model.js';
export { TextModel } from 'vs/editor/common/model/textModel.js';
export { ILanguageFeaturesService } from 'vs/editor/common/services/languageFeatures.js';
export { LanguageFeaturesService } from 'vs/editor/common/services/languageFeaturesService.js';
export { IModelService } from 'vs/editor/common/services/model.js';
export { LanguageService } from 'vs/editor/common/services/languageService.js';
export { ITreeSitterLibraryService } from 'vs/editor/common/services/treeSitter/treeSitterLibraryService.js';
export { ViewEventHandler } from 'vs/editor/common/viewEventHandler.js';
export { VerticalRevealType, type ViewRevealRangeRequestEvent } from 'vs/editor/common/viewEvents.js';
export { MonospaceLineBreaksComputerFactory } from 'vs/editor/common/viewModel/monospaceLineBreaksComputer.js';
export { ViewModel } from 'vs/editor/common/viewModel/viewModelImpl.js';
export { OutgoingViewModelEventKind } from 'vs/editor/common/viewModelEventDispatcher.js';
export { AccessibilitySupport, IAccessibilityService } from 'vs/platform/accessibility/common/accessibility.js';
export { IClipboardService } from 'vs/platform/clipboard/common/clipboardService.js';
export { CommandsRegistry } from 'vs/platform/commands/common/commands.js';
export {
	ConfigurationTarget,
	IConfigurationService,
	type IConfigurationChangeEvent,
} from 'vs/platform/configuration/common/configuration.js';
export { ContextKeyExpr, IContextKeyService, type ContextKeyExpression } from 'vs/platform/contextkey/common/contextkey.js';
export { ContextKeyService } from 'vs/platform/contextkey/browser/contextKeyService.js';
export { IContextViewService } from 'vs/platform/contextview/browser/contextView.js';
export { IDialogService } from 'vs/platform/dialogs/common/dialogs.js';
export { IHoverService } from 'vs/platform/hover/browser/hover.js';
export { InstantiationService } from 'vs/platform/instantiation/common/instantiationService.js';
export { ServiceCollection } from 'vs/platform/instantiation/common/serviceCollection.js';
export { IKeybindingService } from 'vs/platform/keybinding/common/keybinding.js';
export { ILogService, NullLogService } from 'vs/platform/log/common/log.js';
export { INotificationService } from 'vs/platform/notification/common/notification.js';
export { IQuickInputService } from 'vs/platform/quickinput/common/quickInput.js';
export { InMemoryStorageService, IStorageService } from 'vs/platform/storage/common/storage.js';
export { ITelemetryService } from 'vs/platform/telemetry/common/telemetry.js';
export { NullTelemetryService } from 'vs/platform/telemetry/common/telemetryUtils.js';
export { IThemeService } from 'vs/platform/theme/common/themeService.js';
export { IUndoRedoService } from 'vs/platform/undoRedo/common/undoRedo.js';
export { UndoRedoService } from 'vs/platform/undoRedo/common/undoRedoService.js';
export { EditSources } from 'vs/editor/common/textModelEditSource.js';
export type { ServicesAccessor } from 'vs/platform/instantiation/common/instantiation.js';
