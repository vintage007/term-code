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
import type { RenderedView } from './renderer.js';
import { TextInput } from './textInput.js';

/** Potrzebuje go także kontroler szukania z VS Code. */
export const NLS_NO_RESULTS = 'No results';

const MAX_WIDTH = 64,
	MIN_INPUT_WIDTH = 6;
/** Mieści „999 of 999”, więc przy typowej liczbie trafień pole nie zmienia szerokości. */
const MIN_COUNT_WIDTH = 10;

type Toggle = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'searchScope';
/** Miejsce, na którym może być fokus. */
type Stop = 'find' | 'replace' | Toggle | 'replaceAll';

const LABELS = { matchCase: 'Aa', wholeWord: 'ab', isRegex: '.*', preserveCase: 'AB', searchScope: '≡', replaceAll: 'All' } as const;
const OPTION_NAMES = { matchCase: 'Match Case', wholeWord: 'Match Whole Word', isRegex: 'Use Regular Expression' } as const;

interface FindController {
	replaceAll(): void;
	toggleSearchScope(): void;
}

/**
 * Okno szukania i zamiany. Zastępuje `vs/editor/contrib/find/browser/findWidget.ts`, które buduje elementy DOM.
 * Stan, dopasowania, polecenia i skróty pochodzą z VS Code; ta klasa rysuje okno i przenosi fokus między jego polami.
 */
export class FindWidget extends Disposable implements EditorHeader {
	private readonly editor: TerminalCodeEditor;
	private readonly findInput: TextInput;
	private readonly replaceInput: TextInput;
	private focusedStop: Stop | undefined;
	private wasReplaceFocused = false;

	constructor(
		editor: ICodeEditor,
		private readonly controller: FindController,
		private readonly state: FindReplaceState,
	) {
		super();
		// Kontroler dostaje edytor z `TerminalCodeEditor.getContribution`.
		this.editor = editor as unknown as TerminalCodeEditor;
		this.findInput = this._register(new TextInput(this.editor.services, 'Find', this.editor));
		this.replaceInput = this._register(new TextInput(this.editor.services, 'Replace', this.editor));
		this._register(this.findInput.onDidChange(searchString => state.change({ searchString }, true)));
		this._register(this.replaceInput.onDidChange(replaceString => state.change({ replaceString }, false)));
		for (const { editor: input } of [this.findInput, this.replaceInput]) {
			this._register(input.onDidChange(() => this.editor.requestRender()));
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

	//#region Używane przez kontroler szukania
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
	/** Stan opcji widać w oknie cały czas. */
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
		const isOnButton = !this.focusedInput;
		if (event.type === 'key' && !event.ctrl && !event.alt && !event.meta) {
			if (event.key === 'tab') {
				this.focusNextStop(event.shift ? -1 : 1);
				return true;
			}
			if (event.key === 'enter' && isOnButton) {
				this.press(stop);
				return true;
			}
		}
		if (event.type === 'text' && isOnButton) {
			if (event.text === ' ') {
				this.press(stop);
			}
			return true;
		}
		return false;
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

	/** Pole, przyciski i opcjonalny tekst z prawej. Kursor terminala pokazuje, gdzie jest fokus. */
	private line(
		width: number,
		isEditorFocused: boolean,
		stop: 'find' | 'replace',
		buttons: readonly (Toggle | 'replaceAll')[],
		suffix?: Span,
	): { row: Row; cursor: number | undefined } {
		const { theme } = this.editor.services,
			bg = theme.color('editorWidget.background'),
			gap: Span = { text: ' ', fg: bg, bg };
		const labels = buttons.map(button => LABELS[button]);
		const buttonsWidth = labels.reduce((sum, label) => sum + 1 + cellWidth(label), 0),
			suffixWidth = suffix ? 1 + cellWidth(suffix.text) : 0;
		const inputWidth = Math.max(MIN_INPUT_WIDTH, width - 2 - buttonsWidth - suffixWidth);
		const input = (stop === 'find' ? this.findInput : this.replaceInput).render(inputWidth, isEditorFocused && this.focusedStop === stop);
		const row: Span[] = [gap, ...input.row];
		let x = 1 + inputWidth,
			cursor = input.cursor === undefined ? undefined : 1 + input.cursor;
		buttons.forEach((button, i) => {
			const isOn = button !== 'replaceAll' && this.isOn(button);
			row.push(gap, {
				text: labels[i]!,
				fg: theme.color(isOn ? 'inputOption.activeForeground' : 'editorWidget.foreground', 'editorWidget.background'),
				bg: isOn ? theme.color('inputOption.activeBackground', 'editorWidget.background') : bg,
				selected: isOn,
			});
			if (isEditorFocused && this.focusedStop === button) {
				cursor = x + 1;
			}
			x += 1 + cellWidth(labels[i]!);
		});
		return { row: suffix ? [...row, gap, suffix] : row, cursor };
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

	/** Kolejność klawisza Tab jak w VS Code. */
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
		this.editor.services.host.focusEditor();
	}

	private update(): void {
		const { isRevealed, searchString, replaceString } = this.state;
		this.findInput.value = searchString;
		this.replaceInput.value = replaceString;
		if (!isRevealed || (this.focusedStop && !this.stops.includes(this.focusedStop))) {
			this.focusedStop = undefined;
		}
		this.editor.requestRender();
	}
}

/** Zastępuje `findOptionsWidget.ts`: mówi, które opcje są włączone, gdy skrót zmienia je przy zamkniętym oknie szukania. */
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
