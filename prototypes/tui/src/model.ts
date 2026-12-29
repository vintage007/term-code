import { Event } from 'vs/base/common/event.js';
import { TextModel } from 'vs/editor/common/model/textModel.js';
import { ILanguageService } from 'vs/editor/common/languages/language.js';
import { ILanguageConfigurationService, LanguageConfigurationService } from 'vs/editor/common/languages/languageConfigurationRegistry.js';
import { LanguageService } from 'vs/editor/common/services/languageService.js';
import { ITreeSitterLibraryService } from 'vs/editor/common/services/treeSitter/treeSitterLibraryService.js';
import type { IConfigurationService } from 'vs/platform/configuration/common/configuration.js';
import type { IDialogService } from 'vs/platform/dialogs/common/dialogs.js';
import { InstantiationService } from 'vs/platform/instantiation/common/instantiationService.js';
import { ServiceCollection } from 'vs/platform/instantiation/common/serviceCollection.js';
import type { INotificationService } from 'vs/platform/notification/common/notification.js';
import { IUndoRedoService } from 'vs/platform/undoRedo/common/undoRedo.js';
import { UndoRedoService } from 'vs/platform/undoRedo/common/undoRedoService.js';

// Prototyp nie ma ustawień, okien dialogowych ani tree-sittera, więc te usługi są puste.
const configuration = { getValue: () => undefined, onDidChangeConfiguration: Event.None } as unknown as IConfigurationService;
const language = new LanguageService();
const services = new ServiceCollection(
	[ILanguageService, language],
	[ILanguageConfigurationService, new LanguageConfigurationService(configuration, language)],
	[IUndoRedoService, new UndoRedoService({} as IDialogService, {} as INotificationService)],
	[ITreeSitterLibraryService, { supportsLanguage: () => false, getParserClass: () => { throw new Error('Brak tree-sittera'); } } as unknown as ITreeSitterLibraryService],
);
const instantiation = new InstantiationService(services, true);

export function createModel(text: string): TextModel {
	return instantiation.createInstance(TextModel, text, 'plaintext', TextModel.DEFAULT_CREATION_OPTIONS, null);
}
