import { ConfigurationTarget, Emitter, type IConfigurationChangeEvent, type IEditorOptions } from '../../upstream/editor.js';

const COLUMN_SELECTION = 'editor.columnSelection',
	MULTI_CURSOR_MODIFIER = 'editor.multiCursorModifier',
	CONFIRM_SYNC = 'git.confirmSync';

/**
 * Ustawienia, które zmienia menu „Selection” i pytanie przed synchronizacją Gita. Nazwy i wartości domyślne są z VS Code. Zmiany żyją do końca programu,
 * bo `settings.json` nie jest jeszcze obsługiwany. To ta część `IConfigurationService`, której używają wczytane moduły.
 */
export class SessionSettings {
	private readonly values = new Map<string, unknown>([
		[COLUMN_SELECTION, false],
		[MULTI_CURSOR_MODIFIER, 'alt'],
		[CONFIRM_SYNC, true],
	]);
	private readonly didChange = new Emitter<IConfigurationChangeEvent>();
	readonly onDidChangeConfiguration = this.didChange.event;

	/** `undefined` oznacza wartość domyślną, a pusty obiekt brak ustawień. */
	getValue(section?: unknown): unknown {
		return typeof section === 'string' ? this.values.get(section) : {};
	}

	updateValue(key: string, value: unknown): Promise<void> {
		this.values.set(key, value);
		this.didChange.fire({
			source: ConfigurationTarget.MEMORY,
			affectedKeys: new Set([key]),
			change: { keys: [key], overrides: [] },
			affectsConfiguration: section => key === section || key.startsWith(`${section}.`),
		});
		return Promise.resolve();
	}

	/** Opcje edytora pliku. Pola tekstowe mają własne, jak w VS Code. */
	get editorOptions(): IEditorOptions {
		return {
			columnSelection: this.values.get(COLUMN_SELECTION) as boolean,
			multiCursorModifier: this.values.get(MULTI_CURSOR_MODIFIER) as 'alt' | 'ctrlCmd',
		};
	}

	/** Pytanie przed pobraniem i wysłaniem commitów jednym poleceniem. */
	get confirmSync(): boolean {
		return this.values.get(CONFIRM_SYNC) as boolean;
	}
	disableConfirmSync(): Promise<void> {
		return this.updateValue(CONFIRM_SYNC, false);
	}

	toggleMultiCursorModifier(): Promise<void> {
		return this.updateValue(MULTI_CURSOR_MODIFIER, this.editorOptions.multiCursorModifier === 'alt' ? 'ctrlCmd' : 'alt');
	}
}
