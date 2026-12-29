import {
	ContextKeyService,
	Event,
	ICodeEditorService,
	IConfigurationService,
	IContextKeyService,
	IDialogService,
	ILanguageConfigurationService,
	ILanguageService,
	ILogService,
	INotificationService,
	InstantiationService,
	ITelemetryService,
	IThemeService,
	ITreeSitterLibraryService,
	IUndoRedoService,
	LanguageConfigurationService,
	LanguageService,
	NullLogService,
	NullTelemetryService,
	ServiceCollection,
	UndoRedoService,
	type ICodeEditor,
} from '../../upstream/editor.js';
import type { Theme } from '../theme.js';

/** Usługi, których potrzebują model i polecenia edytora VS Code. */
export interface EditorServices {
	readonly instantiation: InstantiationService;
	readonly languages: LanguageService;
	readonly languageConfigurations: ILanguageConfigurationService;
	readonly contextKeys: ContextKeyService;
	readonly theme: Theme;
}

export function createEditorServices(
	theme: Theme,
	activeEditor: () => { readonly editor: ICodeEditor; readonly focused: boolean } | undefined,
	notify: (message: string) => void,
): EditorServices {
	// Ustawienia użytkownika jeszcze nie są obsługiwane; `undefined` oznacza wartość domyślną.
	const configuration = { getValue: () => undefined, onDidChangeConfiguration: Event.None } as unknown as IConfigurationService;
	const languages = new LanguageService();
	const languageConfigurations = new LanguageConfigurationService(configuration, languages);
	const contextKeys = new ContextKeyService(configuration);
	const notifications = {
		info: notify,
		warn: notify,
		error: (error: unknown) => notify(error instanceof Error ? error.message : String(error)),
	} as unknown as INotificationService;
	const codeEditors = {
		getActiveCodeEditor: () => activeEditor()?.editor ?? null,
		getFocusedCodeEditor: () => {
			const active = activeEditor();
			return active?.focused ? active.editor : null;
		},
	} as unknown as ICodeEditorService;
	const instantiation = new InstantiationService(
		new ServiceCollection(
			[IConfigurationService, configuration],
			[ILanguageService, languages],
			[ILanguageConfigurationService, languageConfigurations],
			[IContextKeyService, contextKeys],
			[ILogService, new NullLogService()],
			[INotificationService, notifications],
			// Polecenia VS Code wymagają tej usługi. Ta wersja niczego nie zbiera ani nie wysyła.
			[ITelemetryService, NullTelemetryService],
			[IUndoRedoService, new UndoRedoService({} as IDialogService, notifications)],
			[IThemeService, { getColorTheme: () => theme.data, onDidColorThemeChange: Event.None }],
			[ITreeSitterLibraryService, { supportsLanguage: () => false }],
			[ICodeEditorService, codeEditors],
		),
		true,
	);
	return { instantiation, languages, languageConfigurations, contextKeys, theme };
}
