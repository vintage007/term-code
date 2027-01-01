import { MAX_FILE_BYTES } from '../../shared/limits.js';
import {
	Disposable,
	Emitter,
	EndOfLinePreference,
	PLAINTEXT_LANGUAGE_ID,
	TextModel,
	URI,
	type IEditorOptions,
	type Range,
} from '../../upstream/editor.js';
import { FileOperationError, FileOperationResult, Schemas, VSBuffer, type IFileService } from '../../upstream/remote.js';
import { TerminalCodeEditor } from './codeEditor.js';
import type { Languages } from './languages.js';
import { optionsForTerminal } from './configuration.js';
import { prepareForSaving } from './saveParticipants.js';
import type { EditorServices } from './services.js';

/** The file on disk is newer than the version that was opened. */
export class SaveConflictError extends Error {}

/** A version that no content has: the document stays changed until it is saved. */
const NEVER_SAVED = -1;

/** The saved content: the version on disk and what it corresponds to in the editor. */
export interface WrittenCopy {
	readonly version: DiskVersion;
	readonly contentVersion: number;
}

export interface SaveOptions {
	/** Replaces the version on disk, even when it is newer. */
	readonly overwrite?: boolean;
	/** The program saves, not the user. */
	readonly isAutomatic?: boolean;
}

/** An open file: the content, the editor and the relation to the version on disk. */
export class TextDocument extends Disposable {
	readonly name: string;
	readonly editor: TerminalCodeEditor;
	private readonly didChangeState = this._register(new Emitter<void>());
	readonly onDidChangeState = this.didChangeState.event;
	private savedVersion: number;
	private saving: Promise<void> = Promise.resolve();
	private savesInProgress = 0;
	private saveFailed = false;

	private constructor(
		readonly uri: URI,
		private readonly model: TextModel,
		private version: DiskVersion | undefined,
		private readonly files: IFileService,
		private readonly services: EditorServices,
	) {
		super();
		this.name = nameOf(uri);
		const { settings, modelOptions } = services,
			options = (): IEditorOptions => optionsForTerminal(settings.editorOptions(model.getLanguageId()));
		// Disposal follows the order of registration: the editor must detach from the model before the model goes away.
		this.editor = this._register(new TerminalCodeEditor(model, services, { options: options() }));
		const updateOptions = (): void => this.editor.configuration.updateOptions(options());
		this._register(settings.onDidChangeConfiguration(updateOptions));
		this._register(model.onDidChangeLanguage(updateOptions));
		this._register(modelOptions.follow(model));
		this._register(model);
		this.savedVersion = model.getAlternativeVersionId();
		this._register(model.onDidChangeContent(() => this.didChangeState.fire()));
	}

	static async open(uri: URI, files: IFileService, services: EditorServices, languages: Languages): Promise<TextDocument> {
		const { text, version } = await readTextFile(uri, files);
		const language = services.languages.createByFilepathOrFirstLine(uri, firstLine(text));
		await languages.prepare(language.languageId);
		const options = services.modelOptions.get(language.languageId, uri),
			model = services.instantiation.createInstance(TextModel, text, language, options, uri);
		return new TextDocument(uri, model, version, files, services);
	}

	/** A new file without a place on disk. It gets one on the first save. */
	static createUntitled(name: string, files: IFileService, services: EditorServices): TextDocument {
		const uri = URI.from({ scheme: Schemas.untitled, path: name });
		const options = services.modelOptions.get(PLAINTEXT_LANGUAGE_ID, uri),
			model = services.instantiation.createInstance(TextModel, '', PLAINTEXT_LANGUAGE_ID, options, uri);
		return new TextDocument(uri, model, undefined, files, services);
	}

	/**
	 * The same document under a different address: after a file is renamed or saved under a new name. It loses only the undo history,
	 * because VS Code ties it to the address. Without `written` it keeps the unsaved changes and the version from disk.
	 */
	async withUri(uri: URI, languages: Languages, written?: WrittenCopy): Promise<TextDocument> {
		const language = this.services.languages.createByFilepathOrFirstLine(uri, firstLine(this.text));
		await languages.prepare(language.languageId);
		const options = this.services.modelOptions.get(language.languageId, uri),
			model = this.services.instantiation.createInstance(TextModel, this.text, language, options, uri);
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
	/** The full content together with the BOM and the original line endings. */
	get text(): string {
		return this.model.getValue(EndOfLinePreference.TextDefined, true);
	}

	/** The last save failed, so auto save waits until the user saves the file. */
	get hasSaveFailed(): boolean {
		return this.saveFailed;
	}

	/** The language may have changed together with the settings. */
	async detectLanguage(languages: Languages): Promise<void> {
		const language = this.services.languages.createByFilepathOrFirstLine(this.uri, firstLine(this.text));
		await languages.prepare(language.languageId);
		if (!this._store.isDisposed) {
			this.model.setLanguage(language);
		}
	}

	/** Saves run one after another, so that older content does not overwrite newer. */
	save(options: SaveOptions = {}): Promise<void> {
		this.savesInProgress++;
		const save = this.saving.then(() => this.write(options)).finally(() => this.savesInProgress--);
		this.saving = save.catch(() => undefined);
		return save;
	}
	get isSaving(): boolean {
		return this.savesInProgress > 0;
	}

	/** Finishes when no save is in progress. */
	whenSaved(): Promise<void> {
		return this.saving;
	}

	/** Saves the content in another file and replaces what is in it. */
	async writeTo(target: URI): Promise<WrittenCopy> {
		prepareForSaving(this.editor, this.services.settings, false);
		const contentVersion = this.model.getAlternativeVersionId(),
			{ etag, mtime } = await this.files.writeFile(target, VSBuffer.fromString(this.text));
		return { version: { etag, mtime }, contentVersion };
	}

	private async write({ overwrite = false, isAutomatic = false }: SaveOptions): Promise<void> {
		if (this.isDirty) {
			prepareForSaving(this.editor, this.services.settings, isAutomatic);
		}
		const saved = this.model.getAlternativeVersionId();
		try {
			const { etag, mtime } = await this.files.writeFile(this.uri, VSBuffer.fromString(this.text), overwrite ? {} : this.version);
			this.version = { etag, mtime };
		} catch (error) {
			this.saveFailed = true;
			if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_MODIFIED_SINCE) {
				throw new SaveConflictError(error.message, { cause: error });
			}
			throw error;
		}
		this.saveFailed = false;
		this.savedVersion = saved;
		this.didChangeState.fire();
	}

	/** Loads the content from disk. The previous one can be recovered with undo. */
	revert(): Promise<void> {
		return this.reload(() => true);
	}

	/** After a change on disk shows the new content, as long as the user has not changed anything. */
	async refresh(): Promise<void> {
		await this.saving;
		const stat = await this.files.stat(this.uri).catch(() => undefined);
		if (stat && stat.etag !== this.version?.etag) {
			await this.reload(() => !this.isDirty);
		}
	}

	/** Replaces parts in one undo step. Skips those whose content has changed. Returns the replaced ones. */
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

	/** We check `isAllowed` after reading, because the user may have started typing in the meantime. */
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
		this.saveFailed = false;
		this.savedVersion = this.model.getAlternativeVersionId();
		this.didChangeState.fire();
	}
}

export const nameOf = ({ path }: URI): string => path.slice(path.lastIndexOf('/') + 1);

export const firstLine = (text: string): string => /^.*/.exec(text)![0];

/** A part to replace. `expected` prevents replacing in a place that has changed since it was found. */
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

/** Without a version it means that the file does not exist. */
export async function readTextFile(
	uri: URI,
	files: IFileService,
	maxBytes = MAX_FILE_BYTES,
): Promise<{ text: string; version: DiskVersion | undefined }> {
	try {
		const { value, etag, mtime } = await files.readFile(uri, { limits: { size: maxBytes } });
		return { text: decode(value.buffer), version: { etag, mtime } };
	} catch (error) {
		// A file that does not exist is created on the first save, as in VS Code.
		if (error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_NOT_FOUND) {
			return { text: '', version: undefined };
		}
		throw error;
	}
}

/** We do not open a file in another encoding, because saving would change its content. */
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
