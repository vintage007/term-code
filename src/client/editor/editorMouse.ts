import { MenuId, NavigationCommandRevealType, ViewController } from '../../upstream/commands.js';
import { EditorOption, Position } from '../../upstream/editor.js';
import { dragScrollLines, type MouseEvent, type MouseTarget } from '../terminal/mouse.js';
import type { TerminalCodeEditor } from './codeEditor.js';

type ControllerArguments = ConstructorParameters<typeof ViewController>;
/** Keyboard and DOM event handling. `dispatchMouse`, the only method we use, does not need them. */
const NOT_NEEDED = {} as unknown as ControllerArguments[2] & ControllerArguments[3];

/**
 * The mouse in the editor content and in text fields. Replaces `mouseHandler.ts` and `mouseTarget.ts` from VS Code, which compute the
 * position on DOM elements. The original `ViewController` decides what a click or a drag does.
 */
export class EditorMouse implements MouseTarget {
	private readonly controller: ViewController;
	private startedOnLineNumbers = false;

	constructor(
		private readonly editor: TerminalCodeEditor,
		/** Moves the focus to the clicked place before the cursor changes. */
		private readonly focus: () => void,
	) {
		this.controller = new ViewController(editor.configuration, editor.viewModel, NOT_NEEDED, NOT_NEEDED);
	}

	press(event: MouseEvent): void {
		this.focus();
		if (event.button === 'right') {
			this.openMenu(event);
			return;
		}
		this.startedOnLineNumbers = event.x < this.layout.contentLeft;
		this.dispatch(event, this.positionAt(event), event.shift);
	}

	drag(event: MouseEvent): boolean {
		// The file name field disappears by itself when someone deletes the folder on disk.
		if (this.editor.isDisposed || event.button === 'right') {
			return false;
		}
		const { height, contentLeft, contentWidth } = this.layout,
			lines = this.editor.isSingleLine ? 0 : dragScrollLines(event.y, height);
		if (lines) {
			this.editor.scroll(Math.min(lines, this.hiddenRowsBelow));
		}
		// It is impossible to go past the last column of the window, so on it the selection also includes its character and scrolls the
		// content.
		const isAtRightEdge = event.x >= contentLeft + contentWidth - 1;
		this.dispatch(event, this.edgePositionAt({ ...event, x: event.x + (isAtRightEdge ? 1 : 0) }), true);
		return lines !== 0 || isAtRightEdge;
	}

	private get layout(): { readonly height: number; readonly contentLeft: number; readonly contentWidth: number } {
		return this.editor.getOption(EditorOption.layoutInfo);
	}
	private get hiddenRowsBelow(): number {
		const { viewLayout } = this.editor.viewModel,
			contentHeight = viewLayout.getVerticalOffsetAfterLineNumber(this.editor.viewModel.getLineCount(), true);
		return Math.max(0, contentHeight - viewLayout.getCurrentScrollTop() - this.layout.height);
	}

	private dispatch(event: MouseEvent, position: Position, inSelectionMode: boolean): void {
		// On a Mac, VS Code adds a cursor with `Cmd`. The terminal does not pass it on, so `Ctrl` replaces it on every system.
		const isMetaForCursors = this.editor.getOption(EditorOption.multiCursorModifier) === 'metaKey';
		this.controller.dispatchMouse({
			position,
			mouseColumn: this.cellAt(event.x) + 1,
			revealType: NavigationCommandRevealType.Minimal,
			startedOnLineNumbers: this.startedOnLineNumbers,
			inSelectionMode,
			mouseDownCount: event.clicks,
			altKey: event.alt,
			ctrlKey: event.ctrl && !isMetaForCursors,
			metaKey: event.ctrl && isMetaForCursors,
			shiftKey: event.shift,
			leftButton: event.button === 'left',
			middleButton: event.button === 'middle',
			onInjectedText: false,
		});
	}

	/** As in VS Code, the right button moves the cursor, unless the selection was clicked. */
	private openMenu(event: MouseEvent): void {
		const { editor } = this,
			position = editor.viewModel.coordinatesConverter.convertViewPositionToModelPosition(this.positionAt(event));
		if (!editor.getSelections().some(selection => selection.containsPosition(position))) {
			editor.setPosition(position, 'mouse');
		}
		editor.services.host.showContextMenu(editor.isSimpleWidget ? MenuId.SimpleEditorContext : MenuId.EditorContext);
	}

	/** The cell counted from the start of the line, including those scrolled off to the left. */
	private cellAt(x: number): number {
		return Math.max(0, x - this.layout.contentLeft + Math.floor(this.editor.viewModel.viewLayout.getCurrentScrollLeft()));
	}

	/** The position in the view. Below the last line is the end of the content, as in VS Code. */
	private positionAt({ x, y }: Pick<MouseEvent, 'x' | 'y'>): Position {
		const { viewModel } = this.editor,
			{ viewLayout } = viewModel,
			offset = Math.floor(viewLayout.getCurrentScrollTop()) + y;
		if (viewLayout.isAfterLines(offset)) {
			const lineCount = viewModel.getLineCount();
			return new Position(lineCount, viewModel.getLineMaxColumn(lineCount));
		}
		const line = viewLayout.getLineNumberAtVerticalOffset(offset);
		return new Position(line, this.editor.columnAt(line, this.cellAt(x)));
	}

	/** Outside the view its outermost line counts, and above the first line the start of the content. */
	private edgePositionAt({ x, y }: MouseEvent): Position {
		const last = this.layout.height - 1;
		if (y < 0 && this.editor.viewModel.viewLayout.getCurrentScrollTop() < 1) {
			return new Position(1, 1);
		}
		if (y > last && !this.hiddenRowsBelow) {
			return this.positionAt({ x, y: Number.MAX_SAFE_INTEGER });
		}
		return this.positionAt({ x, y: Math.max(0, Math.min(last, y)) });
	}
}
