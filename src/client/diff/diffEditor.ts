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

/** Tyle po zmianie treści VS Code porównuje strony ponownie. */
const UPDATE_DELAY_MS = 200;
const SEPARATOR = '│',
	LABEL_ROWS = 1;
/**
 * Każda strona ma pół okna, więc numery wierszy zajmują mniej miejsca niż w zwykłym edytorze. Wiersze się nie zawijają,
 * bo te same muszą stać obok siebie.
 */
const SIDE_OPTIONS: IEditorOptions = { lineNumbersMinChars: 3, wordWrap: 'off' };

type Side = 'original' | 'modified';

/** Wersja pliku, której nie da się zmienić, np. z ostatniego commita. */
export interface ReadOnlyVersion {
	/** Rozróżnia wersje tego samego pliku. Rozszerzenie w ścieżce wyznacza kolorowanie. */
	readonly uri: URI;
	readonly text: string;
}

export interface DiffSource {
	/** Nazwa na karcie, np. `a.txt (Index)`. */
	readonly name: string;
	/** Dwa porównania o tym samym kluczu to ta sama karta. */
	readonly key: string;
	/** Plik, którego dotyczy porównanie. Mógł zostać usunięty. */
	readonly resource: URI;
	readonly original: ReadOnlyVersion;
	/** Otwarty plik można w porównaniu zmieniać i zapisywać. */
	readonly modified: TextDocument | ReadOnlyVersion;
	/** Opis nad każdą ze stron. */
	readonly labels: Readonly<Record<Side, readonly string[]>>;
	/** Wczytuje ponownie strony tylko do odczytu. */
	readonly reload: () => Promise<Partial<Record<Side, string>>>;
}

/**
 * Dwie wersje pliku obok siebie: po lewej poprzednia, po prawej nowa. Odpowiada `diffEditorWidget.ts` z VS Code, z tym
 * samym algorytmem i wyróżnieniami. Obie strony to zwykłe edytory, więc działają w nich szukanie, zaznaczanie i kopiowanie.
 */
export class DiffEditor extends Disposable {
	readonly name: string;
	readonly key: string;
	readonly resource: URI;
	/** Otwarty plik po prawej stronie. Należy też do innych kart, więc zwalnia go okno programu. */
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
	/** Pierwsza różnica ma być widoczna, a rozmiar okna znamy dopiero przy rysowaniu. */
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
		// Zwalnianie idzie w kolejności rejestracji: edytor musi odłączyć się od modelu, zanim model zniknie.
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
	/** Strona, do której trafiają klawisze. */
	get activeEditor(): TerminalCodeEditor {
		return this.editors[this.side];
	}
	/** Zaznaczenie w nowej wersji pliku. */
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

	/** Przechodzi do następnej albo poprzedniej różnicy, licząc od kursora. Za ostatnią jest pierwsza. */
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

	/** Pobiera strony tylko do odczytu, bo zmienił się commit albo wybrane do niego zmiany. */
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

	//#region Porównywanie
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
			// Różnica bez wierszy po tej stronie zaczyna się w miejscu, które może być już za końcem pliku.
			this.editors[side].setPosition(new Position(Math.min(difference[side].startLineNumber, model.getLineCount()), 1));
		}
		// Na końcu strona, która ma więcej wierszy, bo jej położenie obejmuje też puste miejsce po drugiej.
		const longer = difference.original.length > difference.modified.length ? 'original' : 'modified',
			{ startLineNumber, endLineNumberExclusive } = difference[longer];
		// Początki wierszy, bo do ich końców długi wiersz przewinąłby się w bok.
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
				// Krótsze wiersze po drugiej stronie nie mogą zatrzymać przewijania w bok.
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
		// Okno szukania ma całą szerokość, bo na połowie by się nie zmieściło.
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
