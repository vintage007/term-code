import { ConfigurationTarget, Emitter, type IConfigurationChangeEvent, type IEditorOptions } from '../../upstream/editor.js';

const COLUMN_SELECTION = 'editor.columnSelection',
	MULTI_CURSOR_MODIFIER = 'editor.multiCursorModifier';

/**
 * Ustawienia, które zmienia menu „Selection”. Nazwy i wartości domyślne są z VS Code. Zmiany żyją do końca programu,
 * bo `settings.json` nie jest jeszcze obsługiwany. To ta część `IConfigurationService`, której używają wczytane moduły.
 */
export class SessionSettings {
	private readonly values = new Map<string, unknown>([
		[COLUMN_SELECTION, false],
		[MULTI_CURSOR_MODIFIER, 'alt'],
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

	toggleMultiCursorModifier(): Promise<void> {
		return this.updateValue(MULTI_CURSOR_MODIFIER, this.editorOptions.multiCursorModifier === 'alt' ? 'ctrlCmd' : 'alt');
	}
}
