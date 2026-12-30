import {
	CONTEXT_FIND_INPUT_FOCUSED,
	CONTEXT_FIND_WIDGET_FOCUSED,
	CONTEXT_REPLACE_INPUT_FOCUSED,
	MATCHES_LIMIT,
	type FindReplaceState,
} from '../../upstream/find.js';
import { Disposable, type ICodeEditor } from '../../upstream/editor.js';
import type { InputEvent } from '../terminal/input.js';
import { fit, type Row, type Span } from '../terminal/screen.js';
import { cellWidth } from '../terminal/text.js';
import type { EditorHeader, TerminalCodeEditor } from './codeEditor.js';
import { formAction, formRow, type FormRow } from './form.js';
import type { RenderedView } from './renderer.js';
import { TextInput } from './textInput.js';

/** The find controller from VS Code needs it too. */
export const NLS_NO_RESULTS = 'No results';

const MAX_WIDTH = 64;
/** Fits "999 of 999", so with a typical number of matches the field does not change its width. */
const MIN_COUNT_WIDTH = 10;

type Toggle = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'searchScope';
/** A place that can have the focus. */
type Stop = 'find' | 'replace' | Toggle | 'replaceAll';

const LABELS = { matchCase: 'Aa', wholeWord: 'ab', isRegex: '.*', preserveCase: 'AB', searchScope: '≡', replaceAll: 'All' } as const;
const OPTION_NAMES = { matchCase: 'Match Case', wholeWord: 'Match Whole Word', isRegex: 'Use Regular Expression' } as const;

interface FindController {
	replaceAll(): void;
	toggleSearchScope(): void;
}

/**
 * The find and replace window. Replaces `vs/editor/contrib/find/browser/findWidget.ts`, which builds DOM elements. The state, matches,
 * commands and shortcuts come from VS Code; this class draws the window and moves the focus between its fields.
 */
export class FindWidget extends Disposable implements EditorHeader {
	private readonly editor: TerminalCodeEditor;
	private readonly findInput: TextInput;
	private readonly replaceInput: TextInput;
	private focusedStop: Stop | undefined;
	private wasReplaceFocused = false;
	/** The fields are just receiving text from the find state, so their change must not go back to it. */
	private isUpdating = false;

	constructor(
		editor: ICodeEditor,
		private readonly controller: FindController,
		private readonly state: FindReplaceState,
	) {
		super();
		// The controller gets the editor from `TerminalCodeEditor.getContribution`.
		this.editor = editor as unknown as TerminalCodeEditor;
		this.findInput = this._register(new TextInput(this.editor.services, 'Find', { owner: this.editor }));
		this.replaceInput = this._register(new TextInput(this.editor.services, 'Replace', { owner: this.editor }));
		this._register(this.findInput.onDidChange(searchString => this.changeState({ searchString }, true)));
		this._register(this.replaceInput.onDidChange(replaceString => this.changeState({ replaceString }, false)));
		for (const [stop, input] of [
			['find', this.findInput],
			['replace', this.replaceInput],
		] as const) {
			this._register(input.editor.onDidChange(() => this.editor.requestRender()));
			this._register(input.onWillFocus(() => this.focusStop(stop)));
		}
		this._register(state.onFindReplaceStateChange(() => this.update()));
		this.editor.addOverlayWidget(this);
		this.update();
	}

	get height(): number {
		return this.state.isRevealed ? (this.state.isReplaceRevealed ? 2 : 1) : 0;
	}
	get hasFocus(): boolean {
		return this.focusedStop !== undefined;
	}
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.focusedStop === 'find' ? this.findInput.editor : this.focusedStop === 'replace' ? this.replaceInput.editor : undefined;
	}

	//#region Used by the find controller
	get lastFocusedInputWasReplace(): boolean {
		return this.wasReplaceFocused;
	}
	focusFindInput(): void {
		this.findInput.select();
		this.focusStop('find');
	}
	focusReplaceInput(): void {
		this.replaceInput.select();
		this.focusStop('replace');
	}
	focusLastElement(): void {
		this.focusStop(this.focusedStop ?? (this.wasReplaceFocused ? 'replace' : 'find'));
	}
	/** The state of the options is visible in the window all the time. */
	highlightFindOptions(): void {}
	//#endregion

	blur(): void {
		this.focusedStop = undefined;
	}

	updateContextKeys(isEditorFocused: boolean): void {
		const { contextKeys } = this.editor.services;
		CONTEXT_FIND_WIDGET_FOCUSED.bindTo(contextKeys).set(isEditorFocused && this.hasFocus);
		CONTEXT_FIND_INPUT_FOCUSED.bindTo(contextKeys).set(isEditorFocused && this.focusedStop === 'find');
		CONTEXT_REPLACE_INPUT_FOCUSED.bindTo(contextKeys).set(isEditorFocused && this.focusedStop === 'replace');
	}

	handleInput(event: InputEvent): boolean {
		const stop = this.focusedStop;
		if (!stop) {
			return false;
		}
		const action = formAction(event, !this.focusedInput);
		if (action === 'next' || action === 'previous') {
			this.focusNextStop(action === 'next' ? 1 : -1);
		} else if (action === 'press') {
			this.press(stop);
		}
		return action !== undefined;
	}

	render(width: number, isEditorFocused: boolean): RenderedView {
		const { theme } = this.editor.services,
			widgetWidth = Math.min(MAX_WIDTH, width),
			left = width - widgetWidth,
			bg = theme.color('editorWidget.background');
		const count: Span = {
			text: this.matchCount().padStart(MIN_COUNT_WIDTH),
			fg: theme.color(this.hasNoResults ? 'errorForeground' : 'editorWidget.foreground', 'editorWidget.background'),
			bg,
		};
		const lines = [
			this.line(widgetWidth, isEditorFocused, 'find', ['matchCase', 'wholeWord', 'isRegex', 'searchScope'], count),
			...(this.state.isReplaceRevealed ? [this.line(widgetWidth, isEditorFocused, 'replace', ['preserveCase', 'replaceAll'])] : []),
		];
		const margin: Row = left ? [{ text: ' '.repeat(left), fg: bg, bg: theme.color('editor.background') }] : [];
		const y = lines.findIndex(line => line.cursor !== undefined);
		return {
			rows: lines.map(({ row }) => [...margin, ...fit(row, widgetWidth, bg)]),
			cursor: y < 0 ? undefined : { x: left + lines[y]!.cursor!, y },
		};
	}

	/** The field, the buttons and optional text on the right. */
	private line(
		width: number,
		isEditorFocused: boolean,
		stop: 'find' | 'replace',
		buttons: readonly (Toggle | 'replaceAll')[],
		suffix?: Span,
	): FormRow {
		const { theme } = this.editor.services,
			bg = theme.color('editorWidget.background'),
			gap: Span = { text: ' ', fg: bg, bg };
		const { row, cursor } = formRow(theme, {
			width: width - 2 - (suffix ? 1 + cellWidth(suffix.text) : 0),
			background: 'editorWidget.background',
			foreground: 'editorWidget.foreground',
			input: stop === 'find' ? this.findInput : this.replaceInput,
			hasInputFocus: isEditorFocused && this.focusedStop === stop,
			buttons: buttons.map(button => ({
				label: LABELS[button],
				isOn: button !== 'replaceAll' && this.isOn(button),
				hasFocus: isEditorFocused && this.focusedStop === button,
				target: { press: () => this.focusStop(button), click: () => this.press(button) },
			})),
		});
		return { row: [gap, ...row, ...(suffix ? [gap, suffix] : [])], cursor: cursor === undefined ? undefined : cursor + 1 };
	}

	private get hasNoResults(): boolean {
		return this.state.searchString !== '' && this.state.matchesCount === 0;
	}

	private matchCount(): string {
		const { matchesCount, matchesPosition } = this.state;
		return matchesCount ? `${matchesPosition || '?'} of ${matchesCount}${matchesCount >= MATCHES_LIMIT ? '+' : ''}` : NLS_NO_RESULTS;
	}

	private isOn(toggle: Toggle): boolean {
		return toggle === 'searchScope' ? this.state.searchScope !== null : this.state[toggle];
	}

	private press(stop: Stop): void {
		if (stop === 'replaceAll') {
			this.controller.replaceAll();
		} else if (stop === 'searchScope') {
			this.controller.toggleSearchScope();
		} else if (stop !== 'find' && stop !== 'replace') {
			this.state.change({ [stop]: !this.state[stop] }, false);
		}
	}

	/** The Tab order as in VS Code. */
	private get stops(): Stop[] {
		return this.state.isReplaceRevealed
			? ['find', 'replace', 'matchCase', 'wholeWord', 'isRegex', 'searchScope', 'preserveCase', 'replaceAll']
			: ['find', 'matchCase', 'wholeWord', 'isRegex', 'searchScope'];
	}

	private focusNextStop(delta: number): void {
		const { stops } = this,
			next = stops[(stops.indexOf(this.focusedStop!) + delta + stops.length) % stops.length]!;
		this.focusStop(next);
	}

	private focusStop(stop: Stop): void {
		this.focusedStop = stop;
		if (stop === 'find' || stop === 'replace') {
			this.wasReplaceFocused = stop === 'replace';
		}
		this.editor.setTextFocused(false);
		this.editor.services.host.focusEditor();
	}

	/** Every state change clears the options that VS Code turns on for a moment, e.g. whole words when selecting occurrences. */
	private changeState(change: Parameters<FindReplaceState['change']>[0], moveCursor: boolean): void {
		if (!this.isUpdating) {
			this.state.change(change, moveCursor);
		}
	}

	private update(): void {
		const { isRevealed, searchString, replaceString } = this.state;
		this.isUpdating = true;
		this.findInput.value = searchString;
		this.replaceInput.value = replaceString;
		this.isUpdating = false;
		if (!isRevealed || (this.focusedStop && !this.stops.includes(this.focusedStop))) {
			this.focusedStop = undefined;
		}
		this.editor.requestRender();
	}
}

/** Replaces `findOptionsWidget.ts`: says which options are on when a shortcut changes them while the find window is closed. */
export class FindOptionsWidget extends Disposable {
	constructor(
		private readonly editor: ICodeEditor,
		private readonly state: FindReplaceState,
	) {
		super();
	}

	highlightFindOptions(): void {
		const enabled = (Object.keys(OPTION_NAMES) as (keyof typeof OPTION_NAMES)[]).filter(option => this.state[option]);
		const names = enabled.map(option => OPTION_NAMES[option]).join(', ');
		(this.editor as unknown as TerminalCodeEditor).services.host.showStatus(`Find options: ${names || 'none'}`);
	}
}
