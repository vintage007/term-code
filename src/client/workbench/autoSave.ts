import { Disposable, toDisposable } from '../../upstream/editor.js';
import type { TextDocument } from '../editor/document.js';
import type { AutoSaveMode } from '../settings/schema.js';
import type { Settings } from '../settings/settings.js';

const AUTO_SAVE = 'files.autoSave';

export interface AutoSaveHost {
	/** Wszystkie otwarte pliki. */
	documents(): readonly TextDocument[];
	save(document: TextDocument): Promise<void>;
}

/** Zapis bez udziału użytkownika według `files.autoSave`. Odpowiada `editorAutoSave.ts` z VS Code. */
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

	/** Kiedy zapisuje się ten plik. */
	modeFor(document: TextDocument): AutoSaveMode {
		return this.settings.read(AUTO_SAVE, languageOf(document));
	}

	/** Terminal ma mówić, kiedy użytkownik przechodzi do innego okna. */
	get needsWindowFocus(): boolean {
		return this.host.documents().some(document => ['onFocusChange', 'onWindowChange'].includes(this.modeFor(document)));
	}

	/** Zmieniła się treść albo plik został zapisany. Każda zmiana odsuwa zapis, żeby nie przerywał pisania. */
	update(document: TextDocument): void {
		this.forget(document);
		if (canSave(document) && this.modeFor(document) === 'afterDelay') {
			const save = (): void => {
				this.forget(document);
				// Ustawienie mogło się zmienić w trakcie czekania.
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

	/** Plik, w którym się teraz pisze. Opuszczony zapisuje się, jeśli tak mówi ustawienie. */
	setFocused(document: TextDocument | undefined): void {
		const previous = this.focused;
		this.focused = document;
		// Plik mógł stracić fokus dlatego, że zamknięto jego kartę.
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
/** Pliku bez nazwy nie ma gdzie zapisać, a po nieudanym zapisie decyduje użytkownik. */
const canSave = (document: TextDocument): boolean => document.isDirty && !document.isUntitled && !document.hasSaveFailed;
