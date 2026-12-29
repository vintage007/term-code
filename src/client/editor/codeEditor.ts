import {
	CommandsRegistry,
	Disposable,
	EditorContextKeys,
	EditorOption,
	EditSources,
	Emitter,
	Handler,
	IThemeService,
	MonospaceLineBreaksComputerFactory,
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
	type ICursorStateComputer,
	type IIdentifiedSingleEditOperation,
	type Position,
	type ServicesAccessor,
	type TextModel,
	type ViewRevealRangeRequestEvent,
} from '../../upstream/editor.js';
import type { Row } from '../terminal/screen.js';
import { TerminalEditorConfiguration } from './configuration.js';
import { measure, renderEditor } from './renderer.js';
import type { EditorServices } from './services.js';

let nextId = 1;

/**
 * Edytor VS Code bez warstwy DOM: model widoku, kursory i polecenia są oryginalne, a zawartość rysuje terminal.
 * Klasa ma tylko te metody `ICodeEditor`, których używają wczytane polecenia (`src/upstream/commands.ts`).
 */
export class TerminalCodeEditor extends Disposable {
	readonly viewModel: ViewModel;
	readonly configuration = this._register(new TerminalEditorConfiguration());
	hasTextFocus: () => boolean = () => false;

	private readonly id = `term-code:${nextId++}`;
	private readonly didChange = this._register(new Emitter<void>());
	/** Zmieniło się coś, co widać: treść, kursor, przewinięcie albo kolory. */
	readonly onDidChange = this.didChange.event;

	constructor(
		readonly model: TextModel,
		private readonly services: EditorServices,
	) {
		super();
		const attachedView = model.onBeforeAttached();
		this._register(toDisposable(() => model.onBeforeDetached(attachedView)));
		const lineBreaks = MonospaceLineBreaksComputerFactory.create(this.configuration.options);
		this.viewModel = this._register(
			new ViewModel(
				1,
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
		this._register(this.viewModel.onEvent(() => this.didChange.fire()));
		const events = new RevealHandler(
			event => this.reveal(event),
			() => this.didChange.fire(),
		);
		this.viewModel.addViewEventHandler(events);
		this._register(toDisposable(() => this.viewModel.removeViewEventHandler(events)));
	}

	/** Ten sam obiekt widziany przez polecenia VS Code. */
	get asCodeEditor(): ICodeEditor {
		return this as unknown as ICodeEditor;
	}

	layout(width: number, height: number): void {
		this.configuration.observeContainer({ width, height });
	}

	render(focused: boolean): { rows: Row[]; cursor: { x: number; y: number } | undefined } {
		return renderEditor(this, this.services.theme, focused);
	}

	updateContextKeys(focused: boolean): void {
		const { contextKeys } = this.services,
			selections = this.getSelections();
		EditorContextKeys.editorTextFocus.bindTo(contextKeys).set(focused);
		EditorContextKeys.focus.bindTo(contextKeys).set(focused);
		EditorContextKeys.textInputFocus.bindTo(contextKeys).set(focused);
		EditorContextKeys.hasNonEmptySelection.bindTo(contextKeys).set(selections.some(selection => !selection.isEmpty()));
		EditorContextKeys.hasMultipleSelections.bindTo(contextKeys).set(selections.length > 1);
		EditorContextKeys.languageId.bindTo(contextKeys).set(this.model.getLanguageId());
		EditorContextKeys.canUndo.bindTo(contextKeys).set(this.model.canUndo());
		EditorContextKeys.canRedo.bindTo(contextKeys).set(this.model.canRedo());
	}

	//#region ICodeEditor
	getId(): string {
		return this.id;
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
	hasWidgetFocus(): boolean {
		return this.hasTextFocus();
	}
	getContribution(): null {
		return null;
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
		this.viewModel.revealRange(
			'api',
			true,
			this.toViewRange(Range.fromPositions(position)),
			VerticalRevealType.Simple,
			ScrollType.Immediate,
		);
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
				this.viewModel.paste(text, pasteOnNewLine, multicursorText, source);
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

	private toViewRange(range: Range): Range {
		return this.viewModel.coordinatesConverter.convertModelRangeToViewRange(range);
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
		const first = Math.min(...targets.map(target => target.startLineNumber)) - 1 - margin,
			last = Math.max(...targets.map(target => target.endLineNumber)) + margin;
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
