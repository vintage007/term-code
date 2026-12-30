import {
	CommandsRegistry,
	Disposable,
	EditorContextKeys,
	EditorExtensionsRegistry,
	EditorOption,
	EditSources,
	Emitter,
	Event,
	Handler,
	InternalEditorAction,
	IThemeService,
	MonospaceLineBreaksComputerFactory,
	OutgoingViewModelEventKind,
	Range,
	ScrollType,
	Selection,
	toDisposable,
	VerticalRevealType,
	ViewEventHandler,
	ViewModel,
	WordOperations,
	type FindComputedEditorOptionValueById,
	type ICodeEditor,
	type ICommand,
	type ICursorPositionChangedEvent,
	type ICursorSelectionChangedEvent,
	type ICursorStateComputer,
	type IDisposable,
	type IEditorAction,
	type IEditorContribution,
	type IEditorOptions,
	type IIdentifiedSingleEditOperation,
	type IModelDecorationsChangeAccessor,
	type Position,
	type ServicesAccessor,
	type TextModel,
	type ViewRevealRangeRequestEvent,
} from '../../upstream/editor.js';
import type { InputEvent } from '../terminal/input.js';
import { withTarget, type Row } from '../terminal/screen.js';
import { TerminalEditorConfiguration } from './configuration.js';
import { EditorMouse } from './editorMouse.js';
import { columnAt, measure, renderEditor, type RenderedView } from './renderer.js';
import type { EditorServices } from './services.js';

let nextId = 1;

const LINE_BREAKS = /[\r\n]+/g;

export interface EditorSettings {
	/** Kolor tła z motywu. */
	readonly background?: string;
	readonly options?: IEditorOptions;
	/** Pole tekstowe, a nie edytor pliku. */
	readonly isSimpleWidget?: boolean;
	/** Pole tekstowe mieści kilka wierszy. */
	readonly isMultiline?: boolean;
	/** Pole na hasło: zamiast znaków widać kropki, a treści nie da się skopiować. */
	readonly isPassword?: boolean;
	/** Edytor, do którego należy pole. Polecenia wydane w polu szukania dotyczą szukania w tym edytorze. */
	readonly owner?: TerminalCodeEditor;
	/** Przenosi fokus do pola klikniętego myszą. Edytor pliku robi to sam. */
	readonly onMousePress?: () => void;
}

/** Pasek nad treścią edytora. W VS Code odpowiada mu widżet nałożony na treść. */
export interface EditorHeader {
	/** Liczba wierszy; zero, gdy pasek jest ukryty. */
	readonly height: number;
	readonly hasFocus: boolean;
	/** Pole, do którego trafia pisanie. Nie ma go, gdy fokus jest na przycisku. */
	readonly focusedInput: TerminalCodeEditor | undefined;
	blur(): void;
	updateContextKeys(isEditorFocused: boolean): void;
	/** Zwraca `true`, gdy zdarzenie zostało obsłużone i nie trafia do skrótów ani do edytora. */
	handleInput(event: InputEvent): boolean;
	render(width: number, isEditorFocused: boolean): RenderedView;
}

/**
 * Edytor VS Code bez warstwy DOM: model widoku, kursory i polecenia są oryginalne, a zawartość rysuje terminal.
 * Klasa ma tylko te metody `ICodeEditor`, których używają wczytane polecenia i szukanie (`src/upstream/commands.ts`).
 */
export class TerminalCodeEditor extends Disposable {
	readonly viewModel: ViewModel;
	readonly configuration: TerminalEditorConfiguration;
	readonly background: string;
	readonly isSimpleWidget: boolean;
	readonly isPassword: boolean;
	/** `Enter` i wklejone końce linii nie dzielą tekstu. */
	readonly isSingleLine: boolean;
	readonly mouse: EditorMouse;
	header: EditorHeader | undefined;

	/** Oznacza też dekoracje edytora w modelu, bo ten sam plik może być naraz na karcie i w porównaniu. */
	private readonly id = nextId++;
	private readonly didChange = this._register(new Emitter<void>());
	/** Zmieniło się coś, co widać: treść, kursor, przewinięcie albo kolory. */
	readonly onDidChange = this.didChange.event;
	private readonly didChangeCursorPosition = this._register(new Emitter<ICursorPositionChangedEvent>());
	private readonly didChangeCursorSelection = this._register(new Emitter<ICursorSelectionChangedEvent>());
	private readonly didBlurEditorText = this._register(new Emitter<void>());
	private wasTextFocused = false;
	private readonly contributions = new Map<string, IEditorContribution>();
	private readonly owner: TerminalCodeEditor | undefined;
	private width = 0;

	constructor(
		readonly model: TextModel,
		readonly services: EditorServices,
		{
			background = 'editor.background',
			options,
			isSimpleWidget = false,
			isMultiline = false,
			isPassword = false,
			owner,
			onMousePress,
		}: EditorSettings = {},
	) {
		super();
		this.background = background;
		this.isSimpleWidget = isSimpleWidget;
		this.isPassword = isPassword;
		this.isSingleLine = isSimpleWidget && !isMultiline;
		this.owner = owner;
		this.configuration = this._register(new TerminalEditorConfiguration(options));
		const attachedView = model.onBeforeAttached();
		this._register(toDisposable(() => model.onBeforeDetached(attachedView)));
		const lineBreaks = MonospaceLineBreaksComputerFactory.create(this.configuration.options);
		this.viewModel = this._register(
			new ViewModel(
				this.id,
				this.configuration,
				model,
				lineBreaks,
				lineBreaks,
				callback => {
					const handle = setImmediate(callback);
					return toDisposable(() => clearImmediate(handle));
				},
				services.languageConfigurations,
				services.instantiation.invokeFunction(accessor => accessor.get(IThemeService)),
				attachedView,
				{ batchChanges: callback => callback() },
			),
		);
		this._register(
			this.viewModel.onEvent(event => {
				if (event.kind === OutgoingViewModelEventKind.CursorStateChanged) {
					const { selections, reason, source } = event,
						[position, ...secondaryPositions] = selections.map(selection => selection.getPosition());
					this.didChangeCursorPosition.fire({ position: position!, secondaryPositions, reason, source });
					this.didChangeCursorSelection.fire({
						selection: selections[0]!,
						secondarySelections: selections.slice(1),
						modelVersionId: event.modelVersionId,
						oldSelections: event.oldSelections,
						oldModelVersionId: event.oldModelVersionId,
						source,
						reason,
					});
				}
				if (event.kind === OutgoingViewModelEventKind.ReadOnlyEditAttempt) {
					services.host.showStatus('Cannot edit in read-only editor');
				}
				this.didChange.fire();
			}),
		);
		// Tylko edytor z fokusem przywraca po cofnięciu zaznaczenie i pokazuje miejsce zmiany. VS Code pomija pozostałe edytory
		// tego samego pliku. U nas jest ich najwyżej dwa, na karcie i w porównaniu, i oba pokazują to samo miejsce.
		this.viewModel.setHasFocus(true);
		const events = new RevealHandler(
			event => this.reveal(event),
			() => this.didChange.fire(),
		);
		this.viewModel.addViewEventHandler(events);
		this._register(toDisposable(() => this.viewModel.removeViewEventHandler(events)));
		this.mouse = new EditorMouse(this, onMousePress ?? (() => this.focus()));
	}

	get isDisposed(): boolean {
		return this._store.isDisposed;
	}

	/** Ten sam obiekt widziany przez polecenia VS Code. */
	get asCodeEditor(): ICodeEditor {
		return this as unknown as ICodeEditor;
	}

	override dispose(): void {
		// Usuwają dekoracje z modelu widoku, więc muszą zniknąć przed nim.
		for (const contribution of this.contributions.values()) {
			contribution.dispose();
		}
		super.dispose();
	}

	/** Pole, do którego trafia pisanie: sam edytor albo pole okna szukania. */
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.header?.hasFocus ? this.header.focusedInput : this;
	}

	layout(width: number, height: number): void {
		this.width = width;
		this.layoutContent(width, height - (this.header?.height ?? 0));
	}
	/** Rozmiar samej treści, bez paska nad nią. */
	layoutContent(width: number, height: number): void {
		this.configuration.observeContainer({ width, height: Math.max(1, height) });
	}

	/** `focused` oznacza, że klawisze trafiają do edytora albo jego okna szukania. */
	render(focused: boolean): RenderedView {
		const view = this.renderContent(focused);
		if (!this.header?.height) {
			return view;
		}
		const header = this.header.render(this.width, focused),
			rows: Row[] = [...header.rows, ...view.rows];
		return { rows, cursor: header.cursor ?? (view.cursor && { x: view.cursor.x, y: view.cursor.y + header.rows.length }) };
	}
	renderContent(focused: boolean): RenderedView {
		const view = renderEditor(this, this.services.theme, focused && this.focusedInput === this);
		return { ...view, rows: view.rows.map(row => withTarget(row, this.mouse)) };
	}

	/** Przewija treść bez ruszania kursora. */
	scroll(lines: number, columns = 0): void {
		const { viewLayout } = this.viewModel;
		if (columns) {
			// VS Code ogranicza przewijanie do najdłuższej linii, a tę zna dopiero po narysowaniu.
			const { startLineNumber, endLineNumber } = viewLayout.getLinesViewportData();
			for (let line = startLineNumber; line <= endLineNumber; line++) {
				const width =
					this.cellOffset(line, this.viewModel.getLineMaxColumn(line)) + this.getOption(EditorOption.revealHorizontalRightPadding);
				viewLayout.setMaxLineWidth(Math.max(viewLayout.getScrollWidth(), width));
			}
		}
		viewLayout.deltaScrollNow(columns, lines);
	}

	updateContextKeys(focused: boolean): void {
		const { contextKeys } = this.services,
			selections = this.getSelections(),
			isTextFocused = focused && this.focusedInput === this;
		this.setTextFocused(isTextFocused);
		EditorContextKeys.editorTextFocus.bindTo(contextKeys).set(isTextFocused);
		EditorContextKeys.columnSelection.bindTo(contextKeys).set(isTextFocused && this.getOption(EditorOption.columnSelection));
		EditorContextKeys.focus.bindTo(contextKeys).set(focused);
		EditorContextKeys.hasNonEmptySelection.bindTo(contextKeys).set(selections.some(selection => !selection.isEmpty()));
		EditorContextKeys.hasMultipleSelections.bindTo(contextKeys).set(selections.length > 1);
		EditorContextKeys.languageId.bindTo(contextKeys).set(this.model.getLanguageId());
		EditorContextKeys.canUndo.bindTo(contextKeys).set(this.model.canUndo());
		EditorContextKeys.canRedo.bindTo(contextKeys).set(this.model.canRedo());
		this.header?.updateContextKeys(focused);
	}

	/** Po utracie fokusu VS Code kończy zaznaczanie kolejnych wystąpień i przywraca opcje szukania, które na ten czas zmienił. */
	setTextFocused(isFocused: boolean): void {
		if (this.wasTextFocused && !isFocused) {
			this.didBlurEditorText.fire();
		}
		this.wasTextFocused = isFocused;
	}

	/** Zmieniło się okno szukania, a nie treść. */
	requestRender(): void {
		this.didChange.fire();
	}

	//#region ICodeEditor
	readonly onDidChangeCursorPosition = this.didChangeCursorPosition.event;
	readonly onDidChangeCursorSelection = this.didChangeCursorSelection.event;
	readonly onDidBlurEditorText = this.didBlurEditorText.event;
	/** Każda karta ma własny edytor, więc jego model się nie zmienia. */
	readonly onDidChangeModel = Event.None;
	onDidChangeModelContent(...args: Parameters<TextModel['onDidChangeContent']>): IDisposable {
		return this.model.onDidChangeContent(...args);
	}
	onDidChangeConfiguration(...args: Parameters<TerminalEditorConfiguration['onDidChange']>): IDisposable {
		return this.configuration.onDidChange(...args);
	}
	getId(): string {
		return `term-code:${this.id}`;
	}
	hasModel(): boolean {
		return true;
	}
	getModel(): TextModel {
		return this.model;
	}
	_getViewModel(): ViewModel {
		return this.viewModel;
	}
	hasTextFocus(): boolean {
		return this.services.host.focusedInput() === this;
	}
	hasWidgetFocus(): boolean {
		return this.hasTextFocus() || (this.header?.hasFocus ?? false);
	}
	focus(): void {
		this.header?.blur();
		this.services.host.focusEditor();
	}
	addOverlayWidget(header: EditorHeader): void {
		this.header = header;
	}
	/** Dodatki edytora VS Code, np. szukanie, powstają przy pierwszym użyciu. */
	getContribution(id: string): IEditorContribution | null {
		if (this.owner) {
			return this.owner.getContribution(id);
		}
		const existing = this.contributions.get(id);
		if (existing || this.isSimpleWidget) {
			return existing ?? null;
		}
		const [description] = EditorExtensionsRegistry.getSomeEditorContributions([id]);
		if (!description) {
			return null;
		}
		const contribution = this.services.instantiation.createInstance(description.ctor, this.asCodeEditor);
		this.contributions.set(id, contribution);
		return contribution;
	}
	getAction(id: string): IEditorAction | null {
		return this.getSupportedActions().find(action => action.id === id) ?? null;
	}
	getSupportedActions(): IEditorAction[] {
		return Array.from(EditorExtensionsRegistry.getEditorActions())
			.map(
				action =>
					new InternalEditorAction(
						action.id,
						action.label,
						action.alias,
						action.metadata,
						action.precondition,
						async args => this.invokeWithinContext(accessor => action.runEditorCommand(accessor, this.asCodeEditor, args)),
						this.services.contextKeys,
					),
			)
			.filter(action => action.isSupported());
	}
	getLayoutInfo(): FindComputedEditorOptionValueById<EditorOption.layoutInfo> {
		return this.getOption(EditorOption.layoutInfo);
	}
	changeDecorations<T>(callback: (accessor: IModelDecorationsChangeAccessor) => T): T | null {
		return this.model.changeDecorations(callback, this.id);
	}
	removeDecorations(ids: string[]): void {
		this.changeDecorations(accessor => accessor.deltaDecorations(ids, []));
	}
	getOption<T extends EditorOption>(id: T): FindComputedEditorOptionValueById<T> {
		return this.configuration.options.get(id);
	}
	getSelection(): Selection {
		return this.viewModel.getSelection();
	}
	getSelections(): Selection[] {
		return this.viewModel.getSelections();
	}
	getPosition(): Position {
		return this.viewModel.getPosition();
	}
	setPosition(position: Position, source = 'api'): void {
		this.setSelections([Selection.fromPositions(position)], source);
	}
	setSelection(range: Range, source = 'api'): void {
		this.setSelections([new Selection(range.startLineNumber, range.startColumn, range.endLineNumber, range.endColumn)], source);
	}
	setSelections(selections: readonly Selection[], source = 'api'): void {
		this.viewModel.setSelections(source, selections);
	}
	revealPosition(position: Position): void {
		this.revealRange(Range.fromPositions(position), VerticalRevealType.Simple);
	}
	revealRangeInCenter(range: Range): void {
		this.revealRange(range, VerticalRevealType.Center);
	}
	revealRangeInCenterIfOutsideViewport(range: Range): void {
		this.revealRange(range, VerticalRevealType.CenterIfOutsideViewport);
	}
	revealAllCursors(revealHorizontal: boolean, minimalReveal?: boolean): void {
		this.viewModel.revealAllCursors('api', revealHorizontal, minimalReveal);
	}
	pushUndoStop(): boolean {
		this.model.pushStackElement();
		return true;
	}
	popUndoStop(): boolean {
		this.model.popStackElement();
		return true;
	}
	executeCommand(source: string | null | undefined, command: ICommand): void {
		this.viewModel.executeCommand(command, source);
	}
	executeCommands(source: string | null | undefined, commands: ICommand[]): void {
		this.viewModel.executeCommands(commands, source);
	}
	getConfiguredWordAtPosition(position: Position): ReturnType<typeof WordOperations.getWordAtPosition> {
		return WordOperations.getWordAtPosition(
			this.model,
			this.getOption(EditorOption.wordSeparators),
			this.getOption(EditorOption.wordSegmenterLocales),
			position,
		);
	}
	invokeWithinContext<T>(callback: (accessor: ServicesAccessor) => T): T {
		return this.services.instantiation.invokeFunction(callback);
	}

	executeEdits(
		source: string | null | undefined,
		edits: IIdentifiedSingleEditOperation[],
		endCursorState?: ICursorStateComputer | Selection[],
	): boolean {
		const computer: ICursorStateComputer = Array.isArray(endCursorState) ? () => endCursorState : (endCursorState ?? (() => null));
		this.viewModel.executeEdits(source, edits, computer, EditSources.unknown({ name: source }));
		return true;
	}

	trigger(source: string | null | undefined, handlerId: Handler | (string & {}), payload: unknown): void {
		const {
			text = '',
			pasteOnNewLine = false,
			multicursorText = null,
		} = (payload ?? {}) as { text?: string; pasteOnNewLine?: boolean; multicursorText?: string[] | null };
		switch (handlerId) {
			case Handler.Type:
				if (text) {
					this.viewModel.type(text, source);
				}
				return;
			case Handler.Paste:
				this.viewModel.paste(this.isSingleLine ? text.replace(LINE_BREAKS, '') : text, pasteOnNewLine, multicursorText, source);
				return;
			case Handler.Cut:
				this.viewModel.cut(source);
				return;
			default: {
				const command = CommandsRegistry.getCommand(handlerId);
				if (command) {
					this.services.instantiation.invokeFunction(command.handler, payload);
				}
			}
		}
	}
	//#endregion

	private revealRange(range: Range, verticalType: VerticalRevealType): void {
		const viewRange = this.viewModel.coordinatesConverter.convertModelRangeToViewRange(range);
		this.viewModel.revealRange('api', true, viewRange, verticalType, ScrollType.Immediate);
	}

	/** W przeglądarce tę część wykonuje widok DOM (`viewLines.ts`). Tu ta sama zasada działa w komórkach. */
	private reveal({ range, selections, verticalType, revealHorizontal, minimalReveal }: ViewRevealRangeRequestEvent): void {
		const targets = selections?.length ? selections : range ? [range] : [];
		if (!targets.length) {
			return;
		}
		const { viewLayout } = this.viewModel,
			height = this.getOption(EditorOption.layoutInfo).height;
		const currentTop = viewLayout.getCurrentScrollTop();
		const margin = minimalReveal ? 0 : Math.min(Math.floor(height / 2), this.getOption(EditorOption.cursorSurroundingLines));
		// Położenie wiersza uwzględnia puste miejsca, które w porównaniu wyrównują obie strony.
		const first = viewLayout.getVerticalOffsetForLineNumber(Math.min(...targets.map(target => target.startLineNumber))) - margin,
			last = viewLayout.getVerticalOffsetForLineNumber(Math.max(...targets.map(target => target.endLineNumber))) + 1 + margin;
		const isVisible = first >= currentTop && last <= currentTop + height;
		let scrollTop = currentTop;
		if (last - first > height) {
			// Kilka kursorów, które nie mieszczą się naraz, nie przewijają widoku.
			if (selections && selections.length > 1) {
				return;
			}
			scrollTop = first;
		} else if (verticalType === VerticalRevealType.Top || (verticalType === VerticalRevealType.Simple && first < currentTop)) {
			scrollTop = first;
		} else if (verticalType === VerticalRevealType.Bottom || (verticalType === VerticalRevealType.Simple && last > currentTop + height)) {
			scrollTop = last - height;
		} else if (verticalType === VerticalRevealType.Center || (verticalType === VerticalRevealType.CenterIfOutsideViewport && !isVisible)) {
			scrollTop = Math.floor((first + last - height) / 2);
		} else if (
			verticalType === VerticalRevealType.NearTop ||
			(verticalType === VerticalRevealType.NearTopIfOutsideViewport && !isVisible)
		) {
			scrollTop = Math.max(last - height, first - Math.max(5, Math.floor(height * 0.2)));
		}
		viewLayout.setScrollPosition(
			{ scrollTop, ...(revealHorizontal && targets.length === 1 ? { scrollLeft: this.horizontalScroll(targets[0]!) } : {}) },
			ScrollType.Immediate,
		);
	}

	private horizontalScroll(target: Range): number {
		const { viewLayout } = this.viewModel,
			{ contentWidth } = this.getOption(EditorOption.layoutInfo),
			padding = this.getOption(EditorOption.revealHorizontalRightPadding);
		const column = target instanceof Selection ? target.positionColumn : target.endColumn,
			line = target instanceof Selection ? target.positionLineNumber : target.endLineNumber;
		const x = this.cellOffset(line, column),
			left = viewLayout.getCurrentScrollLeft();
		// VS Code ogranicza przewijanie do najdłuższej linii, a tę zna dopiero po narysowaniu.
		viewLayout.setMaxLineWidth(Math.max(viewLayout.getScrollWidth(), x + padding + 1));
		if (x < left) {
			return Math.max(0, x < contentWidth - padding ? 0 : x - padding);
		}
		return x >= left + contentWidth ? x - contentWidth + padding : left;
	}

	/** Położenie kolumny w komórkach od początku linii. */
	cellOffset(viewLine: number, column: number): number {
		return measure(this.viewModel.getLineContent(viewLine).slice(0, column - 1), this.model.getOptions().tabSize);
	}
	/** Kolumna w miejscu komórki, liczonej od początku linii. */
	columnAt(viewLine: number, cell: number): number {
		return columnAt(this.viewModel.getLineContent(viewLine), cell, this.model.getOptions().tabSize);
	}
}

class RevealHandler extends ViewEventHandler {
	constructor(
		private readonly reveal: (event: ViewRevealRangeRequestEvent) => void,
		private readonly changed: () => void,
	) {
		super();
	}
	override onRevealRangeRequest(event: ViewRevealRangeRequestEvent): boolean {
		this.reveal(event);
		return true;
	}
	override onDecorationsChanged(): boolean {
		this.changed();
		return true;
	}
}
