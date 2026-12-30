import {
	DisposableStore,
	type IConfigurationService,
	type IDisposable,
	type IUndoRedoService,
	type TextModel,
	type URI,
} from '../../upstream/editor.js';
import { ModelService, type ITextResourcePropertiesService } from '../../upstream/settings.js';
import type { Settings } from '../settings/settings.js';

type CreationOptions = ReturnType<ModelService['getCreationOptions']>;
type IndentOptions = Parameters<TextModel['updateOptions']>[0];

/** Wcięcia, końce wierszy i kolorowanie nawiasów według ustawień. Odczyt ustawień jest z VS Code. */
export class ModelOptions {
	/** Służy tylko do odczytu ustawień. Modele tworzymy sami, bo ten sam plik bywa u nas otwarty także w porównaniu. */
	private readonly service: ModelService;

	constructor(private readonly settings: Settings) {
		const endOfLine = {
			getEOL: (_resource: URI, language?: string): string => {
				const eol = settings.read('files.eol', language);
				return eol === 'auto' ? '\n' : eol;
			},
		} as ITextResourcePropertiesService;
		this.service = new ModelService(
			settings as unknown as IConfigurationService,
			endOfLine,
			{} as IUndoRedoService,
			{} as ConstructorParameters<typeof ModelService>[3],
		);
	}

	get(language: string, resource: URI | undefined, isForSimpleWidget = false): CreationOptions {
		return this.service.getCreationOptions(language, resource, isForSimpleWidget);
	}

	/** Zmiana ustawień lub języka działa od razu w otwartym pliku. */
	follow(model: TextModel): IDisposable {
		let current = this.get(model.getLanguageId(), model.uri);
		const update = (): void => {
			const next = this.get(model.getLanguageId(), model.uri);
			if (JSON.stringify(next) !== JSON.stringify(current)) {
				current = next;
				apply(model, next);
			}
		};
		const subscriptions = new DisposableStore();
		subscriptions.add(this.settings.onDidChangeConfiguration(update));
		subscriptions.add(model.onDidChangeLanguage(update));
		return subscriptions;
	}

	dispose(): void {
		this.service.dispose();
	}
}

/** Odpowiada `ModelService._setModelOptionsForModel` z VS Code. */
function apply(model: TextModel, { detectIndentation, insertSpaces, tabSize, indentSize, ...options }: CreationOptions): void {
	const shared: IndentOptions = {
		trimAutoWhitespace: options.trimAutoWhitespace,
		bracketColorizationOptions: options.bracketPairColorizationOptions,
	};
	if (detectIndentation) {
		model.detectIndentation(insertSpaces, tabSize);
		model.updateOptions(shared);
	} else {
		model.updateOptions({ ...shared, insertSpaces, tabSize, indentSize });
	}
}
