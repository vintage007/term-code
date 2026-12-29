import { MAX_FILE_BYTES } from '../../shared/limits.js';
import { Disposable, Emitter, EndOfLinePreference, TextModel, type Range, type URI } from '../../upstream/editor.js';
import { FileOperationError, FileOperationResult, VSBuffer, type IFileService } from '../../upstream/remote.js';
import { TerminalCodeEditor } from './codeEditor.js';
import type { Languages } from './languages.js';
import { MODEL_OPTIONS, type EditorServices } from './services.js';

/** Plik na dysku jest nowszy niż wersja, którą otwarto. */
export class SaveConflictError extends Error {}

/** Otwarty plik: treść, edytor i związek z wersją na dysku. */
export class TextDocument extends Disposable {
	readonly editor: TerminalCodeEditor;
	private readonly didChangeState = this._register(new Emitter<void>());
	readonly onDidChangeState = this.didChangeState.event;
	private savedVersion: number;
	private saving: Promise<void> = Promise.resolve();

	private constructor(
		readonly uri: URI,
		readonly name: string,
		private readonly model: TextModel,
		private version: DiskVersion | undefined,
		private readonly files: IFileService,
		services: EditorServices,
	) {
		super();
		// Zwalnianie idzie w kolejności rejestracji: edytor musi odłączyć się od modelu, zanim model zniknie.
		this.editor = this._register(new TerminalCodeEditor(model, services));
		this._register(model);
		this.savedVersion = model.getAlternativeVersionId();
		this._register(model.onDidChangeContent(() => this.didChangeState.fire()));
	}

	static async open(uri: URI, files: IFileService, services: EditorServices, languages: Languages): Promise<TextDocument> {
		const { text, version } = await readTextFile(uri, files);
		const language = services.languages.createByFilepathOrFirstLine(uri, /^.*/.exec(text)![0]);
		await languages.prepare(language.languageId);
		const model = services.instantiation.createInstance(TextModel, text, language, MODEL_OPTIONS, uri);
		return new TextDocument(uri, uri.path.slice(uri.path.lastIndexOf('/') + 1), model, version, files, services);
	}

	get isDirty(): boolean {
		return this.model.getAlternativeVersionId() !== this.savedVersion;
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
function decode(bytes: Uint8Array): string {
	if (bytes.includes(0)) {
		throw new Error('The file is binary and cannot be displayed in the text editor');
	}
	try {
		return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
	} catch (error) {
		throw new Error('The file is not encoded in UTF-8 and other encodings are not supported yet', { cause: error });
	}
}
