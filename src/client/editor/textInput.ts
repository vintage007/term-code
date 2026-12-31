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
import { TerminalCodeEditor, type EditorSettings } from './codeEditor.js';
import type { RenderedView } from './renderer.js';
import type { EditorServices } from './services.js';

const BACKGROUND = 'input.background';
/** A field is meant to be just a field: no line number, sticky scroll or closing of brackets. */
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

/** A long line wraps, and the field does not scroll past the content. */
const MULTILINE_OPTIONS: IEditorOptions = { ...OPTIONS, wordWrap: 'on', wrappingIndent: 'none', scrollBeyondLastLine: false };

/** A text field. It is the VS Code editor, so the same shortcuts work in it as in a file. */
class EditorInput extends Disposable {
	readonly editor: TerminalCodeEditor;
	protected readonly model: TextModel;
	private readonly didChange = this._register(new Emitter<string>());
	readonly onDidChange = this.didChange.event;
	private readonly willFocus = this._register(new Emitter<void>());
	/** The field was clicked, so its owner should move the focus to it. */
	readonly onWillFocus = this.willFocus.event;

	constructor(
		protected readonly services: EditorServices,
		settings: EditorSettings,
	) {
		super();
		this.model = services.instantiation.createInstance(TextModel, '', PLAINTEXT_LANGUAGE_ID, MODEL_OPTIONS, null);
		// Disposal follows the order of registration: the editor must detach from the model before the model goes away.
		this.editor = this._register(
			new TerminalCodeEditor(this.model, services, {
				background: BACKGROUND,
				isSimpleWidget: true,
				...settings,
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
			this.editor.setPosition(this.model.getFullModelRange().getEndPosition());
			this.editor.revealPosition(this.editor.getPosition());
		}
	}

	/** The hint in an empty field. */
	protected hint(text: string, width: number): Row {
		const { theme } = this.services;
		const hint: Span = {
			// May be a name from the user's file, e.g. a command from `keybindings.json`.
			text: ellipsize(sanitize(text), width),
			fg: theme.color('input.placeholderForeground', BACKGROUND),
			bg: theme.color(BACKGROUND),
		};
		return withTarget(fit([hint], width, hint.bg), this.editor.mouse);
	}
}

/** A single-line field. */
export class TextInput extends EditorInput {
	constructor(
		services: EditorServices,
		private readonly placeholder: string,
		settings: Pick<EditorSettings, 'owner' | 'isPassword'> = {},
	) {
		super(services, { options: OPTIONS, ...settings });
	}

	/** The start and end of the selection. */
	get selection(): readonly [number, number] {
		const { startColumn, endColumn } = this.editor.getSelection();
		return [startColumn - 1, endColumn - 1];
	}

	/** Selects the characters from `start` to `end`; the cursor goes to the end. */
	select(start = 0, end = this.value.length): void {
		this.editor.setSelection(new Selection(1, start + 1, 1, end + 1));
		this.editor.revealPosition(this.editor.getPosition());
	}

	/** Types text in place of the selection; empty text only removes it. */
	replaceSelection(text: string): void {
		// A source other than the keyboard types the text as one change, not character by character.
		if (text) {
			this.editor.trigger('replaceSelection', 'type', { text });
		} else {
			this.editor.trigger('replaceSelection', 'cut', undefined);
		}
	}

	render(width: number, isFocused: boolean, placeholder = this.placeholder): { row: Row; cursor: number | undefined } {
		this.editor.layout(width, 1);
		const { rows, cursor } = this.editor.render(isFocused);
		return { row: this.value ? rows[0]! : this.hint(placeholder, width), cursor: cursor?.x };
	}
}

/** A field that grows together with its text. */
export class TextArea extends EditorInput {
	private rows = 1;

	constructor(services: EditorServices) {
		super(services, { options: MULTILINE_OPTIONS, isMultiline: true });
	}

	/** The cursor is in the last line, so the down arrow has nowhere left to go. */
	get isOnLastRow(): boolean {
		const { viewModel } = this.editor;
		return viewModel.getPrimaryCursorState().viewState.position.lineNumber === viewModel.getLineCount();
	}

	render(width: number, maxRows: number, isFocused: boolean, placeholder: string): RenderedView {
		// We learn the number of lines only after wrapping the text to the field's width. Every size change requests another draw,
		// so a field with unchanged content must not change it.
		this.editor.layout(width, this.rows);
		this.rows = Math.min(maxRows, this.editor.viewModel.getLineCount());
		this.editor.layout(width, this.rows);
		const { rows, cursor } = this.editor.render(isFocused);
		return { rows: this.value ? rows : [this.hint(placeholder, width)], cursor };
	}
}
