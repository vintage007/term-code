import { MAX_FILE_BYTES } from '../../shared/limits.js';
import { Disposable, Emitter, EndOfLinePreference, PLAINTEXT_LANGUAGE_ID, TextModel, URI, type Range } from '../../upstream/editor.js';
import { FileOperationError, FileOperationResult, Schemas, VSBuffer, type IFileService } from '../../upstream/remote.js';
import { TerminalCodeEditor } from './codeEditor.js';
import type { Languages } from './languages.js';
import { MODEL_OPTIONS, type EditorServices } from './services.js';

/** Plik na dysku jest nowszy niż wersja, którą otwarto. */
export class SaveConflictError extends Error {}

/** Wersja, której żadna treść nie ma: dokument zostaje zmieniony aż do zapisu. */
const NEVER_SAVED = -1;

/** Zapisana treść: wersja na dysku i to, czemu odpowiada w edytorze. */
export interface WrittenCopy {
	readonly version: DiskVersion;
	readonly contentVersion: number;
}

/** Otwarty plik: treść, edytor i związek z wersją na dysku. */
export class TextDocument extends Disposable {
	readonly name: string;
	readonly editor: TerminalCodeEditor;
	private readonly didChangeState = this._register(new Emitter<void>());
	readonly onDidChangeState = this.didChangeState.event;
	private savedVersion: number;
	private saving: Promise<void> = Promise.resolve();

	private constructor(
		readonly uri: URI,
		private readonly model: TextModel,
		private version: DiskVersion | undefined,
		private readonly files: IFileService,
		private readonly services: EditorServices,
	) {
		super();
		this.name = nameOf(uri);
		const { settings } = services;
		// Zwalnianie idzie w kolejności rejestracji: edytor musi odłączyć się od modelu, zanim model zniknie.
		this.editor = this._register(new TerminalCodeEditor(model, services, { options: settings.editorOptions }));
		this._register(settings.onDidChangeConfiguration(() => this.editor.configuration.updateOptions(settings.editorOptions)));
		this._register(model);
		this.savedVersion = model.getAlternativeVersionId();
		this._register(model.onDidChangeContent(() => this.didChangeState.fire()));
	}

	static async open(uri: URI, files: IFileService, services: EditorServices, languages: Languages): Promise<TextDocument> {
		const { text, version } = await readTextFile(uri, files);
		const language = services.languages.createByFilepathOrFirstLine(uri, firstLine(text));
		await languages.prepare(language.languageId);
		const model = services.instantiation.createInstance(TextModel, text, language, MODEL_OPTIONS, uri);
		return new TextDocument(uri, model, version, files, services);
	}

	/** Nowy plik bez miejsca na dysku. Dostaje je przy pierwszym zapisie. */
	static createUntitled(name: string, files: IFileService, services: EditorServices): TextDocument {
		const uri = URI.from({ scheme: Schemas.untitled, path: name });
		const model = services.instantiation.createInstance(TextModel, '', PLAINTEXT_LANGUAGE_ID, MODEL_OPTIONS, uri);
		return new TextDocument(uri, model, undefined, files, services);
	}

	/**
	 * Ten sam dokument pod innym adresem: po zmianie nazwy pliku albo po zapisie pod nową. Traci tylko historię cofania,
	 * bo VS Code łączy ją z adresem. Bez `written` zachowuje niezapisane zmiany i wersję z dysku.
	 */
	async withUri(uri: URI, languages: Languages, written?: WrittenCopy): Promise<TextDocument> {
		const language = this.services.languages.createByFilepathOrFirstLine(uri, firstLine(this.text));
		await languages.prepare(language.languageId);
		const model = this.services.instantiation.createInstance(TextModel, this.text, language, MODEL_OPTIONS, uri);
		model.updateOptions(this.model.getOptions());
		const document = new TextDocument(uri, model, written ? written.version : this.version, this.files, this.services);
		if (written ? written.contentVersion !== this.model.getAlternativeVersionId() : this.isDirty) {
			document.savedVersion = NEVER_SAVED;
		}
		document.editor.setSelections(this.editor.getSelections());
		document.editor.revealPosition(this.editor.getPosition());
		return document;
	}

	get isUntitled(): boolean {
		return this.uri.scheme === Schemas.untitled;
	}
	get isDirty(): boolean {
		return this.isUntitled ? this.model.getValueLength() > 0 : this.model.getAlternativeVersionId() !== this.savedVersion;
	}
	/** Pełna treść razem ze znacznikiem BOM i oryginalnymi końcami linii. */
	get text(): string {
		return this.model.getValue(EndOfLinePreference.TextDefined, true);
	}

	/** Zapisy wykonują się po kolei, żeby starsza treść nie nadpisała nowszej. */
	save(options: { overwrite: boolean } = { overwrite: false }): Promise<void> {
		const save = this.saving.then(() => this.write(options.overwrite));
		this.saving = save.catch(() => undefined);
		return save;
	}

	/** Kończy się, gdy żaden zapis nie jest w toku. */
	whenSaved(): Promise<void> {
		return this.saving;
	}

	/** Zapisuje treść w innym pliku i zastępuje to, co w nim jest. */
	async writeTo(target: URI): Promise<WrittenCopy> {
		const contentVersion = this.model.getAlternativeVersionId(),
			{ etag, mtime } = await this.files.writeFile(target, VSBuffer.fromString(this.text));
		return { version: { etag, mtime }, contentVersion };
	}

	private async write(overwrite: boolean): Promise<void> {
		const saved = this.model.getAlternativeVersionId();
		try {
			const { etag, mtime } = await this.files.writeFile(this.uri, VSBuffer.fromString(this.text), overwrite ? {} : this.version);
			this.version = { etag, mtime };
		} catch (error) {
			if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_MODIFIED_SINCE) {
				throw new SaveConflictError(error.message, { cause: error });
			}
			throw error;
		}
		this.savedVersion = saved;
		this.didChangeState.fire();
	}

	/** Wczytuje treść z dysku. Wcześniejszą można odzyskać cofnięciem. */
	revert(): Promise<void> {
		return this.reload(() => true);
	}

	/** Po zmianie na dysku pokazuje nową treść, o ile użytkownik niczego nie zmienił. */
	async refresh(): Promise<void> {
		await this.saving;
		const stat = await this.files.stat(this.uri).catch(() => undefined);
		if (stat && stat.etag !== this.version?.etag) {
			await this.reload(() => !this.isDirty);
		}
	}

	/** Zamienia fragmenty jednym krokiem cofania. Pomija te, których treść się zmieniła. Zwraca zamienione. */
	replace(replacements: readonly Replacement[]): Replacement[] {
		const current = replacements.filter(
			({ range, expected }) => withPlainLineEnds(this.model.getValueInRange(range)) === withPlainLineEnds(expected),
		);
		this.editor.pushUndoStop();
		this.editor.executeEdits(
			'searchReplace',
			current.map(({ range, text }) => ({ range, text })),
		);
		this.editor.pushUndoStop();
		return current;
	}

	/** `isAllowed` sprawdzamy po odczycie, bo w jego trakcie użytkownik mógł zacząć pisać. */
	private async reload(isAllowed: () => boolean): Promise<void> {
		const { text, version } = await readTextFile(this.uri, this.files);
		if (!isAllowed()) {
			return;
		}
		this.version = version;
		if (text !== this.text) {
			const selections = this.editor.getSelections();
			this.editor.pushUndoStop();
			this.editor.executeEdits('revert', [{ range: this.model.getFullModelRange(), text: text.replace(/^\ufeff/, '') }], selections);
			this.editor.pushUndoStop();
		}
		this.savedVersion = this.model.getAlternativeVersionId();
		this.didChangeState.fire();
	}
}

export const nameOf = ({ path }: URI): string => path.slice(path.lastIndexOf('/') + 1);

export const firstLine = (text: string): string => /^.*/.exec(text)![0];

/** Fragment do zamiany. `expected` chroni przed zamianą w miejscu, które od wyszukania się zmieniło. */
export interface Replacement {
	readonly range: Range;
	readonly expected: string;
	readonly text: string;
}

export const withPlainLineEnds = (text: string): string => text.replace(/\r\n/g, '\n');

export interface DiskVersion {
	readonly etag: string;
	readonly mtime: number;
}

/** Bez wersji oznacza, że pliku nie ma. */
export async function readTextFile(uri: URI, files: IFileService): Promise<{ text: string; version: DiskVersion | undefined }> {
	try {
		const { value, etag, mtime } = await files.readFile(uri, { limits: { size: MAX_FILE_BYTES } });
		return { text: decode(value.buffer), version: { etag, mtime } };
	} catch (error) {
		// Nieistniejący plik powstanie przy pierwszym zapisie, tak jak w VS Code.
		if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
			return { text: '', version: undefined };
		}
		throw error;
	}
}

/** Pliku w innym kodowaniu nie otwieramy, bo zapis zmieniłby jego treść. */
export function decode(bytes: Uint8Array): string {
	if (bytes.includes(0)) {
		throw new Error('The file is binary and cannot be displayed in the text editor');
	}
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch (error) {
		throw new Error('The file is not encoded in UTF-8 and other encodings are not supported yet', { cause: error });
	}
}
