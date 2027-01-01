import type { MenuId } from '../../upstream/commands.js';
import {
	ContextKeyService,
	IAccessibilityService,
	IClipboardService,
	ICodeEditorService,
	IConfigurationService,
	IContextKeyService,
	IContextViewService,
	IDialogService,
	IHoverService,
	IKeybindingService,
	ILanguageConfigurationService,
	ILanguageFeaturesService,
	ILanguageService,
	ILogService,
	IModelService,
	InMemoryStorageService,
	INotificationService,
	InstantiationService,
	IQuickInputService,
	IStorageService,
	ITelemetryService,
	IThemeService,
	ITreeSitterLibraryService,
	IUndoRedoService,
	LanguageConfigurationService,
	LanguageFeaturesService,
	LanguageService,
	NullLogService,
	NullTelemetryService,
	ServiceCollection,
	TextModel,
	UndoRedoService,
	type ILanguageSelection,
	type ITextModelCreationOptions,
	type URI,
} from '../../upstream/editor.js';
import type { Theme } from '../theme.js';
import type { TerminalCodeEditor } from './codeEditor.js';
import type { Settings } from '../settings/settings.js';
import { ModelOptions } from './modelOptions.js';

/** What the editor needs from the program window. */
export interface EditorHost {
	readonly activeEditor: () => TerminalCodeEditor | undefined;
	/** The editor or text field that receives typing. */
	readonly focusedInput: () => TerminalCodeEditor | undefined;
	/** Moves the focus to the editor of the active tab. */
	readonly focusEditor: () => void;
	readonly quickInput: () => IQuickInputService;
	readonly notify: (message: string) => void;
	/** Shows text on the status bar until the next key. */
	readonly showStatus: (message: string) => void;
	/** Opens a menu at the place where the right mouse button was pressed. */
	readonly showContextMenu: (menu: MenuId) => void;
}

/** Services needed by the model and commands of the VS Code editor. */
export interface EditorServices {
	readonly host: EditorHost;
	readonly instantiation: InstantiationService;
	readonly languages: LanguageService;
	readonly languageConfigurations: ILanguageConfigurationService;
	readonly contextKeys: ContextKeyService;
	readonly settings: Settings;
	readonly modelOptions: ModelOptions;
	readonly theme: Theme;
}

/**
 * A model that takes its undo history with it. The history belongs to the address of the file and outlives the model, so without this
 * `Ctrl+Z` in a file that was closed and opened again would reach for the previous model, and that ends the program. In VS Code
 * `ModelService` looks after it.
 */
export function createModel(
	{ instantiation }: EditorServices,
	text: string,
	language: string | ILanguageSelection,
	options: ITextModelCreationOptions,
	uri: URI | null,
): TextModel {
	const model = instantiation.createInstance(TextModel, text, language, options, uri);
	model.onWillDispose(() => instantiation.invokeFunction(accessor => accessor.get(IUndoRedoService).removeElements(model.uri)));
	return model;
}

export function createEditorServices(theme: Theme, settings: Settings, host: EditorHost): EditorServices {
	const modelOptions = new ModelOptions(settings),
		configuration = settings as unknown as IConfigurationService;
	const languages = new LanguageService();
	const languageConfigurations = new LanguageConfigurationService(configuration, languages);
	const contextKeys = new ContextKeyService(configuration);
	const notifications = {
		info: host.notify,
		warn: host.notify,
		error: (error: unknown) => host.notify(error instanceof Error ? error.message : String(error)),
		notify: ({ message }: { message: unknown }) => host.notify(String(message)),
	} as unknown as INotificationService;
	const codeEditors = {
		getActiveCodeEditor: () => host.activeEditor() ?? null,
		getFocusedCodeEditor: () => host.focusedInput() ?? null,
	} as unknown as ICodeEditorService;
	// The selection list itself uses these services, so it is created after them.
	const quickInput = {
		pick: (...args: Parameters<IQuickInputService['pick']>) => host.quickInput().pick(...args),
		createInputBox: () => host.quickInput().createInputBox(),
	};
	const instantiation = new InstantiationService(
		new ServiceCollection(
			[IConfigurationService, configuration],
			[ILanguageService, languages],
			[ILanguageConfigurationService, languageConfigurations],
			[ILanguageFeaturesService, new LanguageFeaturesService()],
			[IContextKeyService, contextKeys],
			[ILogService, new NullLogService()],
			[INotificationService, notifications],
			// VS Code commands require this service. This version collects and sends nothing.
			[ITelemetryService, NullTelemetryService],
			[IUndoRedoService, new UndoRedoService({} as IDialogService, notifications)],
			[IThemeService, { getColorTheme: () => theme.data, onDidColorThemeChange: theme.onDidChange }],
			[ITreeSitterLibraryService, { supportsLanguage: () => false }],
			[ICodeEditorService, codeEditors],
			[
				IModelService,
				{
					getCreationOptions: (language: string, resource: URI | undefined, isForSimpleWidget: boolean) =>
						modelOptions.get(language, resource, isForSimpleWidget),
				},
			],
			[IQuickInputService, quickInput],
			// Find options and command history live until the program ends.
			[IStorageService, new InMemoryStorageService()],
			// The find controller only passes them on to the window, and our window does not use them.
			[IAccessibilityService, {}],
			[IClipboardService, {}],
			[IContextViewService, {}],
			[IHoverService, {}],
			[IKeybindingService, {}],
		),
		true,
	);
	return { host, instantiation, languages, languageConfigurations, contextKeys, settings, modelOptions, theme };
}
