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
	UndoRedoService,
	type URI,
} from '../../upstream/editor.js';
import type { Theme } from '../theme.js';
import type { TerminalCodeEditor } from './codeEditor.js';
import type { Settings } from '../settings/settings.js';
import { ModelOptions } from './modelOptions.js';

/** To, czego edytor potrzebuje od okna programu. */
export interface EditorHost {
	readonly activeEditor: () => TerminalCodeEditor | undefined;
	/** Edytor albo pole tekstowe, do którego trafia pisanie. */
	readonly focusedInput: () => TerminalCodeEditor | undefined;
	/** Przenosi fokus do edytora aktywnej karty. */
	readonly focusEditor: () => void;
	readonly quickInput: () => IQuickInputService;
	readonly notify: (message: string) => void;
	/** Pokazuje tekst na pasku stanu do następnego klawisza. */
	readonly showStatus: (message: string) => void;
	/** Otwiera menu w miejscu, w którym naciśnięto prawy przycisk myszy. */
	readonly showContextMenu: (menu: MenuId) => void;
}

/** Usługi, których potrzebują model i polecenia edytora VS Code. */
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
	// Lista wyboru sama używa tych usług, więc powstaje po nich.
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
			// Polecenia VS Code wymagają tej usługi. Ta wersja niczego nie zbiera ani nie wysyła.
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
			// Opcje szukania i historia poleceń żyją do końca programu.
			[IStorageService, new InMemoryStorageService()],
			// Kontroler szukania tylko przekazuje je do okna, a nasze okno ich nie używa.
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
