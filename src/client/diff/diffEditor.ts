import {
	Disposable,
	Emitter,
	Position,
	Range,
	ScrollType,
	TextModel,
	toDisposable,
	type Selection,
	type IEditorOptions,
	type URI,
} from '../../upstream/editor.js';
import { TerminalCodeEditor } from '../editor/codeEditor.js';
import { firstLine, TextDocument } from '../editor/document.js';
import { carryFind } from '../editor/find.js';
import type { Languages } from '../editor/languages.js';
import type { RenderedView } from '../editor/renderer.js';
import { optionsForTerminal } from '../editor/configuration.js';
import type { EditorServices } from '../editor/services.js';
import type { Row, Span } from '../terminal/screen.js';
import { breadcrumbs } from '../workbench/views.js';
import { decorate, findDifferences, findGaps, type Difference, type Gap } from './differences.js';

/** How long after a content change VS Code compares the sides again. */
const UPDATE_DELAY_MS = 200;
const SEPARATOR = '│',
	LABEL_ROWS = 1;
/**
 * Each side has half the window, so line numbers take less space than in an ordinary editor. Lines do not wrap, because matching ones must
 * be next to each other.
 */
const SIDE_OPTIONS: IEditorOptions = { lineNumbersMinChars: 3, wordWrap: 'off' };

type Side = 'original' | 'modified';

/** A version of the file that cannot be changed, e.g. from the last commit. */
export interface ReadOnlyVersion {
	/** Tells versions of the same file apart. The extension in the path decides the highlighting. */
	readonly uri: URI;
	readonly text: string;
}

export interface DiffSource {
	/** The name on the tab, e.g. `a.txt (Index)`. */
	readonly name: string;
	/** Two comparisons with the same key are the same tab. */
	readonly key: string;
	/** The file that the comparison concerns. It may have been deleted. */
	readonly resource: URI;
	readonly original: ReadOnlyVersion;
	/** An open file can be changed and saved in the comparison. */
	readonly modified: TextDocument | ReadOnlyVersion;
	/** The description above each side. */
	readonly labels: Readonly<Record<Side, readonly string[]>>;
	/** Reloads the read-only sides. */
	readonly reload: () => Promise<Partial<Record<Side, string>>>;
}

/**
 * Two versions of a file side by side: the previous one on the left, the new one on the right. Corresponds to `diffEditorWidget.ts` from VS
 * Code, with the same algorithm and highlights. Both sides are ordinary editors, so finding, selecting and copying work in them.
 */
export class DiffEditor extends Disposable {
	readonly name: string;
	readonly key: string;
	readonly resource: URI;
	/** The open file on the right side. It also belongs to other tabs, so the program window releases it. */
	readonly document: TextDocument | undefined;

	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly editors: Readonly<Record<Side, TerminalCodeEditor>>;
	private readonly decorations: Record<Side, string[]> = { original: [], modified: [] };
	private readonly gaps: Record<Side, string[]> = { original: [], modified: [] };
	private side: Side = 'modified';
	private differences: readonly Difference[] = [];
	private updateTimer: NodeJS.Timeout | undefined;
	private isScrolling = false;
	/** The first difference should be visible, and we learn the window size only when drawing. */
	private isFirstRender = true;

	private constructor(
		private readonly source: DiffSource,
		private readonly services: EditorServices,
	) {
		super();
		this.name = source.name;
		this.key = source.key;
		this.resource = source.resource;
		const { modified } = source;
		this.document = modified instanceof TextDocument ? modified : undefined;
		this.editors = {
			original: this.createEditor('original', this.createModel(source.original)),
			modified:
				modified instanceof TextDocument
					? this.createEditor('modified', modified.editor.model, { readOnly: false })
					: this.createEditor('modified', this.createModel(modified)),
		};
		this.linkScrolling('original', 'modified');
		this.linkScrolling('modified', 'original');
		this._register(toDisposable(() => clearTimeout(this.updateTimer)));
		this.compare();
	}

	static async create(source: DiffSource, services: EditorServices, languages: Languages): Promise<DiffEditor> {
		const versions = [source.original, ...(source.modified instanceof TextDocument ? [] : [source.modified])];
		await Promise.all(versions.map(version => languages.prepare(languageOf(version, services).languageId)));
		return new DiffEditor(source, services);
	}

	private createModel(version: ReadOnlyVersion): TextModel {
		const language = languageOf(version, this.services);
		const options = this.services.modelOptions.get(language.languageId, version.uri);
		return this.services.instantiation.createInstance(TextModel, version.text, language, options, version.uri);
	}

	private createEditor(side: Side, model: TextModel, { readOnly } = { readOnly: true }): TerminalCodeEditor {
		const { services } = this,
			{ settings, modelOptions } = services;
		const options = (): IEditorOptions => optionsForTerminal(settings.editorOptions(model.getLanguageId()), { ...SIDE_OPTIONS, readOnly });
		const editor = this._register(
			new TerminalCodeEditor(model, services, {
				options: options(),
				onMousePress: () => this.focusSide(side),
			}),
		);
		// Disposal follows the order of registration: the editor must detach from the model before the model goes away.
		if (readOnly) {
			this._register(model);
			this._register(modelOptions.follow(model));
		}
		this._register(settings.onDidChangeConfiguration(() => editor.configuration.updateOptions(options())));
		this._register(editor.onDidChange(() => this.didChange.fire()));
		this._register(model.onDidChangeContent(() => this.compareSoon()));
		return editor;
	}

	get isDirty(): boolean {
		return this.document?.isDirty ?? false;
	}
	/** The side that receives the keys. */
	get activeEditor(): TerminalCodeEditor {
		return this.editors[this.side];
	}
	/** The selection in the new version of the file. */
	get modifiedSelection(): Selection {
		return this.editors.modified.getSelection();
	}

	focusSide(side: Side): void {
		if (side !== this.side) {
			const previous = this.activeEditor;
			this.side = side;
			carryFind(previous, this.activeEditor);
		}
		this.activeEditor.focus();
	}
	focusOtherSide(): void {
		this.focusSide(this.side === 'original' ? 'modified' : 'original');
	}

	scroll(lines: number, columns: number): void {
		this.activeEditor.scroll(lines, columns);
	}

	/** Goes to the next or previous difference, counting from the cursor. After the last one comes the first. */
	goToDifference(delta: 1 | -1): void {
		const { differences, side } = this,
			line = this.activeEditor.getPosition().lineNumber;
		const found =
			delta > 0
				? differences.findIndex(difference => difference[side].startLineNumber > line)
				: differences.findLastIndex(difference => difference[side].startLineNumber < line);
		const index = found >= 0 ? found : delta > 0 ? 0 : differences.length - 1;
		this.reveal(differences[index]);
		this.services.host.showStatus(differences.length ? `Change ${index + 1} of ${differences.length}` : 'There are no changes');
	}

	/** Fetches the read-only sides, because the commit or the changes staged for it have changed. */
	async reload(): Promise<void> {
		const texts = await this.source.reload();
		if (this._store.isDisposed) {
			return;
		}
		const changed = (['original', 'modified'] as const).filter(side => {
			const text = texts[side];
			return text !== undefined && text !== this.editors[side].model.getValue();
		});
		if (!changed.length) {
			return;
		}
		const { viewLayout } = this.activeEditor.viewModel,
			position = { scrollTop: viewLayout.getCurrentScrollTop(), scrollLeft: viewLayout.getCurrentScrollLeft() };
		for (const side of changed) {
			this.editors[side].model.setValue(texts[side]!);
		}
		this.compare();
		viewLayout.setScrollPosition(position, ScrollType.Immediate);
	}

	//#region Comparing
	private compareSoon(): void {
		clearTimeout(this.updateTimer);
		this.updateTimer = setTimeout(() => this.compare(), UPDATE_DELAY_MS);
	}

	private compare(): void {
		clearTimeout(this.updateTimer);
		const { original, modified } = this.editors;
		this.differences = findDifferences(original.model.getLinesContent(), modified.model.getLinesContent());
		const decorations = decorate(this.differences),
			gaps = findGaps(this.differences);
		for (const side of ['original', 'modified'] as const) {
			const editor = this.editors[side];
			editor.changeDecorations(accessor => {
				this.decorations[side] = accessor.deltaDecorations(this.decorations[side], decorations[side]);
			});
			this.showGaps(side, gaps[side]);
		}
		this.didChange.fire();
	}

	private showGaps(side: Side, gaps: readonly Gap[]): void {
		this.editors[side].viewModel.changeWhitespace(accessor => {
			for (const id of this.gaps[side]) {
				accessor.removeWhitespace(id);
			}
			this.gaps[side] = gaps.map(({ afterLine, rows }) => accessor.insertWhitespace(afterLine, 0, rows, 0));
		});
	}

	private reveal(difference: Difference | undefined): void {
		if (!difference) {
			return;
		}
		for (const side of ['original', 'modified'] as const) {
			const { model } = this.editors[side];
			// A difference without lines on this side starts at a place that may already be past the end of the file.
			this.editors[side].setPosition(new Position(Math.min(difference[side].startLineNumber, model.getLineCount()), 1));
		}
		// The side with more lines goes last, because its position also covers the empty space on the other one.
		const longer = difference.original.length > difference.modified.length ? 'original' : 'modified',
			{ startLineNumber, endLineNumberExclusive } = difference[longer];
		// The starts of lines, because a long line would scroll sideways to reach their ends.
		this.editors[longer].revealRangeInCenter(new Range(startLineNumber, 1, endLineNumberExclusive - 1, 1));
	}

	private linkScrolling(from: Side, to: Side): void {
		const source = this.editors[from].viewModel.viewLayout,
			target = this.editors[to].viewModel.viewLayout;
		this._register(
			source.onDidScroll(({ scrollTop, scrollLeft }) => {
				if (this.isScrolling) {
					return;
				}
				this.isScrolling = true;
				// Shorter lines on the other side must not stop sideways scrolling.
				target.setMaxLineWidth(Math.max(target.getScrollWidth(), source.getScrollWidth()));
				target.setScrollPosition({ scrollTop, scrollLeft }, ScrollType.Immediate);
				this.isScrolling = false;
			}),
		);
	}
	//#endregion

	render(width: number, rows: number, hasFocus: boolean): RenderedView {
		const { theme } = this.services,
			leftWidth = Math.floor((width - 1) / 2),
			rightWidth = width - 1 - leftWidth,
			{ original, modified } = this.editors;
		// The find window has the full width, because it would not fit in half.
		const searched = [this.activeEditor, original, modified].find(editor => editor.header?.height),
			find = searched?.header?.render(width, hasFocus),
			contentY = LABEL_ROWS + (find?.rows.length ?? 0);
		original.layoutContent(leftWidth, rows - contentY);
		modified.layoutContent(rightWidth, rows - contentY);
		if (this.isFirstRender) {
			this.isFirstRender = false;
			this.reveal(this.differences[0]);
		}
		const left = original.renderContent(hasFocus && this.side === 'original'),
			right = modified.renderContent(hasFocus && this.side === 'modified'),
			{ labels } = this.source;
		const separator: Span = { text: SEPARATOR, fg: theme.color('sideBar.border'), bg: theme.color('editor.background') };
		const join = (leftRow: Row, rightRow: Row): Row => [...leftRow, separator, ...rightRow];
		return {
			rows: [
				join(breadcrumbs(theme, leftWidth, labels.original), breadcrumbs(theme, rightWidth, labels.modified)),
				...(find?.rows ?? []),
				...left.rows.map((row, y) => join(row, right.rows[y] ?? [])),
			],
			cursor:
				shift(find?.cursor, 0, LABEL_ROWS) ??
				shift(left.cursor, 0, contentY) ??
				shift(right.cursor, leftWidth + SEPARATOR.length, contentY),
		};
	}
}

const shift = (cursor: RenderedView['cursor'], x: number, y: number): RenderedView['cursor'] =>
	cursor && { x: cursor.x + x, y: cursor.y + y };

const languageOf = (
	{ uri, text }: ReadOnlyVersion,
	{ languages }: EditorServices,
): ReturnType<EditorServices['languages']['createByFilepathOrFirstLine']> => languages.createByFilepathOrFirstLine(uri, firstLine(text));
