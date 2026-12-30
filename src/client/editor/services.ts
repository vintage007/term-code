import type { MenuId } from '../../upstream/commands.js';
import {
	ContextKeyService,
	Event,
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
} from '../../upstream/editor.js';
import type { Theme } from '../theme.js';
import type { TerminalCodeEditor } from './codeEditor.js';
import { SessionSettings } from './settings.js';

/** `DEFAULT_CREATION_OPTIONS` nie wykrywa wcięć, choć domyślne ustawienia VS Code to robią. */
export const MODEL_OPTIONS = { ...TextModel.DEFAULT_CREATION_OPTIONS, detectIndentation: true };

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
	readonly settings: SessionSettings;
	readonly theme: Theme;
}

export function createEditorServices(theme: Theme, host: EditorHost): EditorServices {
	const settings = new SessionSettings(),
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
			[IThemeService, { getColorTheme: () => theme.data, onDidColorThemeChange: Event.None }],
			[ITreeSitterLibraryService, { supportsLanguage: () => false }],
			[ICodeEditorService, codeEditors],
			[IModelService, { getCreationOptions: () => MODEL_OPTIONS }],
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
	return { host, instantiation, languages, languageConfigurations, contextKeys, settings, theme };
}
