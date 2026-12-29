import {
	EndOfLinePreference,
	PLAINTEXT_LANGUAGE_ID,
	Disposable,
	Emitter,
	Selection,
	TextModel,
	type IEditorOptions,
} from '../../upstream/editor.js';
import { fit, withTarget, type Row, type Span } from '../terminal/screen.js';
import { ellipsize, sanitize } from '../terminal/text.js';
import { TerminalCodeEditor } from './codeEditor.js';
import type { EditorServices } from './services.js';

const BACKGROUND = 'input.background';
/** Pole ma być tylko polem: bez numeru linii, podpowiedzi struktury i domykania nawiasów. */
const OPTIONS: IEditorOptions = {
	lineNumbers: 'off',
	lineNumbersMinChars: 0,
	lineDecorationsWidth: 0,
	renderLineHighlight: 'none',
	guides: { indentation: false, bracketPairs: false },
	matchBrackets: 'never',
	autoClosingBrackets: 'never',
	autoClosingQuotes: 'never',
	autoSurround: 'never',
	emptySelectionClipboard: false,
	revealHorizontalRightPadding: 1,
};
const MODEL_OPTIONS = {
	...TextModel.DEFAULT_CREATION_OPTIONS,
	isForSimpleWidget: true,
	bracketPairColorizationOptions: { enabled: false, independentColorPoolPerBracketType: false },
};

/** Jednowierszowe pole tekstowe. To edytor VS Code, więc działają w nim te same skróty co w pliku. */
export class TextInput extends Disposable {
	readonly editor: TerminalCodeEditor;
	private readonly model: TextModel;
	private readonly didChange = this._register(new Emitter<string>());
	readonly onDidChange = this.didChange.event;
	private readonly willFocus = this._register(new Emitter<void>());
	/** Kliknięto w pole, więc jego właściciel ma przenieść do niego fokus. */
	readonly onWillFocus = this.willFocus.event;

	constructor(
		private readonly services: EditorServices,
		private readonly placeholder: string,
		owner?: TerminalCodeEditor,
	) {
		super();
		this.model = services.instantiation.createInstance(TextModel, '', PLAINTEXT_LANGUAGE_ID, MODEL_OPTIONS, null);
		// Zwalnianie idzie w kolejności rejestracji: edytor musi odłączyć się od modelu, zanim model zniknie.
		this.editor = this._register(
			new TerminalCodeEditor(this.model, services, {
				background: BACKGROUND,
				options: OPTIONS,
				isSimpleWidget: true,
				owner,
				onMousePress: () => this.willFocus.fire(),
			}),
		);
		this._register(this.model);
		this._register(this.model.onDidChangeContent(() => this.didChange.fire(this.value)));
	}

	get value(): string {
		return this.model.getValue(EndOfLinePreference.LF);
	}
	set value(value: string) {
		if (value !== this.value) {
			this.model.setValue(value);
			this.select(value.length, value.length);
		}
	}

	/** Początek i koniec zaznaczenia. */
	get selection(): readonly [number, number] {
		const { startColumn, endColumn } = this.editor.getSelection();
		return [startColumn - 1, endColumn - 1];
	}

	/** Zaznacza znaki od `start` do `end`; kursor staje na końcu. */
	select(start = 0, end = this.value.length): void {
		this.editor.setSelection(new Selection(1, start + 1, 1, end + 1));
		this.editor.revealPosition(this.editor.getPosition());
	}

	/** Wpisuje tekst w miejsce zaznaczenia; pusty tylko je usuwa. */
	replaceSelection(text: string): void {
		// Źródło inne niż klawiatura wpisuje tekst jedną zmianą, a nie znak po znaku.
		if (text) {
			this.editor.trigger('replaceSelection', 'type', { text });
		} else {
			this.editor.trigger('replaceSelection', 'cut', undefined);
		}
	}

	render(width: number, isFocused: boolean, placeholder = this.placeholder): { row: Row; cursor: number | undefined } {
		const { theme } = this.services;
		this.editor.layout(width, 1);
		const { rows, cursor } = this.editor.render(isFocused);
		const hint: Span = {
			// Bywa nazwą z pliku użytkownika, np. polecenia z `keybindings.json`.
			text: ellipsize(sanitize(placeholder), width),
			fg: theme.color('input.placeholderForeground', BACKGROUND),
			bg: theme.color(BACKGROUND),
		};
		const row = this.value ? rows[0]! : withTarget(fit([hint], width, hint.bg), this.editor.mouse);
		return { row, cursor: cursor?.x };
	}
}
