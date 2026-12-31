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
	/** The background color from the theme. */
	readonly background?: string;
	readonly options?: IEditorOptions;
	/** A text field, not a file editor. */
	readonly isSimpleWidget?: boolean;
	/** The text field holds several lines. */
	readonly isMultiline?: boolean;
	/** A password field: dots are shown instead of characters, and the content cannot be copied. */
	readonly isPassword?: boolean;
	/** The editor that the field belongs to. Commands issued in the find field concern finding in that editor. */
	readonly owner?: TerminalCodeEditor;
	/** Moves the focus to a field clicked with the mouse. A file editor does this itself. */
	readonly onMousePress?: () => void;
}

/** A bar above the editor content. In VS Code it corresponds to a widget laid over the content. */
export interface EditorHeader {
	/** The number of lines; zero when the bar is hidden. */
	readonly height: number;
	readonly hasFocus: boolean;
	/** The field that receives typing. There is none when the focus is on a button. */
	readonly focusedInput: TerminalCodeEditor | undefined;
	blur(): void;
	updateContextKeys(isEditorFocused: boolean): void;
	/** Returns `true` when the event was handled and goes neither to the shortcuts nor to the editor. */
	handleInput(event: InputEvent): boolean;
	render(width: number, isEditorFocused: boolean): RenderedView;
}

/**
 * The VS Code editor without the DOM layer: the view model, cursors and commands are original, and the terminal draws the content. The
 * class has only those `ICodeEditor` methods that the loaded commands and find use (`src/upstream/commands.ts`).
 */
export class TerminalCodeEditor extends Disposable {
	readonly viewModel: ViewModel;
	readonly configuration: TerminalEditorConfiguration;
	readonly background: string;
	readonly isSimpleWidget: boolean;
	readonly isPassword: boolean;
	/** `Enter` and pasted line endings do not split the text. */
	readonly isSingleLine: boolean;
	readonly mouse: EditorMouse;
	header: EditorHeader | undefined;

	/** Also marks the editor's decorations in the model, because the same file may be on a tab and in a comparison at once. */
	private readonly id = nextId++;
	private readonly didChange = this._register(new Emitter<void>());
	/** Something visible changed: the content, the cursor, the scroll position or the colors. */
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
		// Only the editor with the focus restores the selection after an undo and shows the place of the change. VS Code skips the other
		// editors of the same file. Here there are at most two of them, on a tab and in a comparison, and both show the same place.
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

	/** The same object as seen by VS Code commands. */
	get asCodeEditor(): ICodeEditor {
		return this as unknown as ICodeEditor;
	}

	override dispose(): void {
		// They remove decorations from the view model, so they must go away before it.
		for (const contribution of this.contributions.values()) {
			contribution.dispose();
		}
		super.dispose();
	}

	/** The field that receives typing: the editor itself or a field of the find window. */
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.header?.hasFocus ? this.header.focusedInput : this;
	}

	layout(width: number, height: number): void {
		this.width = width;
		this.layoutContent(width, height - (this.header?.height ?? 0));
	}
	/** The size of the content alone, without the bar above it. */
	layoutContent(width: number, height: number): void {
		this.configuration.observeContainer({ width, height: Math.max(1, height) });
	}

	/** `focused` means that keys go to the editor or its find window. */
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

	/** Scrolls the content without moving the cursor. */
	scroll(lines: number, columns = 0): void {
		const { viewLayout } = this.viewModel;
		if (columns) {
			// VS Code limits scrolling to the longest line, and it knows that line only after drawing.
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

	/** When it loses the focus, VS Code stops selecting further occurrences and restores the find options it changed for that time. */
	setTextFocused(isFocused: boolean): void {
		if (this.wasTextFocused && !isFocused) {
			this.didBlurEditorText.fire();
		}
		this.wasTextFocused = isFocused;
	}

	/** The find window changed, not the content. */
	requestRender(): void {
		this.didChange.fire();
	}

	//#region ICodeEditor
	readonly onDidChangeCursorPosition = this.didChangeCursorPosition.event;
	readonly onDidChangeCursorSelection = this.didChangeCursorSelection.event;
	readonly onDidBlurEditorText = this.didBlurEditorText.event;
	/** Every tab has its own editor, so its model does not change. */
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
	/** VS Code editor contributions, e.g. find, are created on first use. */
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

	/** In a browser the DOM view (`viewLines.ts`) does this part. Here the same rule works in cells. */
	private reveal({ range, selections, verticalType, revealHorizontal, minimalReveal }: ViewRevealRangeRequestEvent): void {
		const targets = selections?.length ? selections : range ? [range] : [];
		if (!targets.length) {
			return;
		}
		const { viewLayout } = this.viewModel,
			height = this.getOption(EditorOption.layoutInfo).height;
		const currentTop = viewLayout.getCurrentScrollTop();
		const margin = minimalReveal ? 0 : Math.min(Math.floor(height / 2), this.getOption(EditorOption.cursorSurroundingLines));
		// The position of a line includes the empty space that aligns both sides in a comparison.
		const first = viewLayout.getVerticalOffsetForLineNumber(Math.min(...targets.map(target => target.startLineNumber))) - margin,
			last = viewLayout.getVerticalOffsetForLineNumber(Math.max(...targets.map(target => target.endLineNumber))) + 1 + margin;
		const isVisible = first >= currentTop && last <= currentTop + height;
		let scrollTop = currentTop;
		if (last - first > height) {
			// Several cursors that do not fit at once do not scroll the view.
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
		// VS Code limits scrolling to the longest line, and it knows that line only after drawing.
		viewLayout.setMaxLineWidth(Math.max(viewLayout.getScrollWidth(), x + padding + 1));
		if (x < left) {
			return Math.max(0, x < contentWidth - padding ? 0 : x - padding);
		}
		return x >= left + contentWidth ? x - contentWidth + padding : left;
	}

	/** The position of a column in cells from the start of the line. */
	cellOffset(viewLine: number, column: number): number {
		return measure(this.viewModel.getLineContent(viewLine).slice(0, column - 1), this.model.getOptions().tabSize);
	}
	/** The column at a cell, counted from the start of the line. */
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
