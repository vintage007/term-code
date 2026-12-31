import { Disposable, toDisposable } from '../../upstream/editor.js';
import type { TextDocument } from '../editor/document.js';
import type { AutoSaveMode } from '../settings/schema.js';
import type { Settings } from '../settings/settings.js';

const AUTO_SAVE = 'files.autoSave';

export interface AutoSaveHost {
	/** All open files. */
	documents(): readonly TextDocument[];
	save(document: TextDocument): Promise<void>;
}

/** Saving without the user according to `files.autoSave`. Corresponds to `editorAutoSave.ts` from VS Code. */
export class AutoSave extends Disposable {
	private readonly timers = new Map<TextDocument, NodeJS.Timeout>();
	private focused: TextDocument | undefined;

	constructor(
		private readonly settings: Settings,
		private readonly host: AutoSaveHost,
	) {
		super();
		this._register(
			settings.onDidChangeConfiguration(event => {
				if (event.affectsConfiguration(AUTO_SAVE)) {
					this.saveWhere(mode => mode !== 'off');
				}
			}),
		);
		this._register(toDisposable(() => this.timers.forEach(timer => clearTimeout(timer))));
	}

	/** When this file is saved. */
	modeFor(document: TextDocument): AutoSaveMode {
		return this.settings.read(AUTO_SAVE, languageOf(document));
	}

	/** The terminal should report when the user switches to another window. */
	get needsWindowFocus(): boolean {
		return this.host.documents().some(document => ['onFocusChange', 'onWindowChange'].includes(this.modeFor(document)));
	}

	/** The content changed or the file was saved. Every change postpones the save, so as not to interrupt typing. */
	update(document: TextDocument): void {
		this.forget(document);
		if (canSave(document) && this.modeFor(document) === 'afterDelay') {
			const save = (): void => {
				this.forget(document);
				// The setting may have changed while waiting.
				if (canSave(document) && this.modeFor(document) === 'afterDelay') {
					void this.host.save(document);
				}
			};
			this.timers.set(document, setTimeout(save, this.settings.read('files.autoSaveDelay', languageOf(document))));
		}
	}

	forget(document: TextDocument): void {
		clearTimeout(this.timers.get(document));
		this.timers.delete(document);
	}

	/** The file being typed in now. One that was left is saved, if the setting says so. */
	setFocused(document: TextDocument | undefined): void {
		const previous = this.focused;
		this.focused = document;
		// The file may have lost the focus because its tab was closed.
		const isLeft = previous !== undefined && previous !== document && this.host.documents().includes(previous);
		if (isLeft && canSave(previous) && this.modeFor(previous) === 'onFocusChange') {
			void this.host.save(previous);
		}
	}

	windowLostFocus(): void {
		this.saveWhere(mode => mode === 'onFocusChange' || mode === 'onWindowChange');
	}

	private saveWhere(isMatching: (mode: AutoSaveMode) => boolean): void {
		for (const document of this.host.documents()) {
			if (canSave(document) && isMatching(this.modeFor(document))) {
				void this.host.save(document);
			}
		}
	}
}

const languageOf = ({ editor }: TextDocument): string => editor.model.getLanguageId();
/** An untitled file has nowhere to be saved, and after a failed save the user decides. */
const canSave = (document: TextDocument): boolean => document.isDirty && !document.isUntitled && !document.hasSaveFailed;
