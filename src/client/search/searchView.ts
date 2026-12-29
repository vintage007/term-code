import { Disposable, DisposableStore, Emitter, type Event, type URI } from '../../upstream/editor.js';
import type { IRange } from '../../upstream/quickInput.js';
import type { IFileService } from '../../upstream/remote.js';
import {
	CancellationTokenSource,
	escapeRegExpCharacters,
	isCancellationError,
	SearchContext,
	SearchStateKey,
	SearchUIState,
} from '../../upstream/textSearch.js';
import type { TerminalCodeEditor } from '../editor/codeEditor.js';
import type { TextDocument } from '../editor/document.js';
import { formAction, formRow, type FormButton, type FormRow } from '../editor/form.js';
import type { RenderedView } from '../editor/renderer.js';
import type { EditorServices } from '../editor/services.js';
import { TextInput } from '../editor/textInput.js';
import type { InputEvent } from '../terminal/input.js';
import type { MouseTarget } from '../terminal/mouse.js';
import { fit, withTarget, type Row, type Span } from '../terminal/screen.js';
import { sanitize } from '../terminal/text.js';
import { ListViewport, type ListView } from '../workbench/list.js';
import { wrap } from '../workbench/views.js';
import { replaceOnDisk } from './diskReplace.js';
import { SearchHighlights } from './highlights.js';
import * as messages from './messages.js';
import { resultRow } from './renderer.js';
import { resultsText } from './resultText.js';
import { FileResult, Match, SearchResults, type ResultItem } from './searchResults.js';
import type { TextSearch, TextSearchHost } from './textSearch.js';

/** Domyślne `search.searchOnTypeDebouncePeriod`. */
const TYPING_DELAY_MS = 300;
/** Tyle po zmianie otwartego pliku VS Code szuka w nim ponownie. */
const DOCUMENT_DELAY_MS = 250;
/** Tyle poprzednie wyniki zostają na ekranie. Szybkie wyszukiwanie podmienia je raz, bez migania. */
const REVEAL_DELAY_MS = 150;
/** Mieści najdłuższy komunikat razem z liczbą wyników w pasku szerokości 30. */
const MAX_MESSAGE_ROWS = 6;
const BACKGROUND = 'sideBar.background',
	FOREGROUND = 'sideBar.foreground';

type Field = 'find' | 'replace' | 'includes' | 'excludes';
type Toggle = 'matchCase' | 'wholeWord' | 'isRegex' | 'preserveCase' | 'useExcludes';
/** Miejsce, na którym może być fokus. */
type Stop = Field | Toggle | 'toggleReplace' | 'toggleDetails' | 'replaceAll' | 'results';

const LABELS = { matchCase: 'Aa', wholeWord: 'ab', isRegex: '.*', preserveCase: 'AB', useExcludes: '⊘', replaceAll: 'All' } as const;
const PLACEHOLDERS: Record<Field, string> = {
	find: 'Search',
	replace: 'Replace',
	includes: 'files to include',
	excludes: 'files to exclude',
};
const FIELDS = Object.keys(PLACEHOLDERS) as Field[];

export interface SearchViewHost extends TextSearchHost {
	readonly files: IFileService;
	readonly onDidOpenDocument: Event<TextDocument>;
	/** Bez dokumentu, gdy pliku nie udało się otworzyć; powód zna już użytkownik. */
	open(uri: URI, range: IRange | undefined, moveFocus: boolean): Promise<TextDocument | undefined>;
	save(document: TextDocument): Promise<boolean>;
	ask(message: string, detail: string, buttons: readonly string[]): Promise<string | undefined>;
	reportError(message: string): void;
	/** Przenosi fokus na pasek boczny, bo kliknięto w ten widok. */
	focus(): void;
	/** Otwiera menu wyników w miejscu, w którym naciśnięto prawy przycisk myszy. */
	showMenu(): void;
	/** Następne zdarzenia czekają na wynik, bo dotyczą już otwartego pliku. */
	navigate<T>(action: Promise<T>): Promise<T>;
}

/** Widok „Search” na pasku bocznym. Odpowiada `searchView.ts` z VS Code bez drzewa katalogów, edytora wyników i AI. */
export class SearchView extends Disposable implements ListView {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	private readonly inputs: Record<Field, TextInput>;
	private readonly toggles: Record<Toggle, boolean> = {
		matchCase: false,
		wholeWord: false,
		isRegex: false,
		preserveCase: false,
		useExcludes: true,
	};
	private readonly highlights: SearchHighlights;
	private stop: Stop = 'find';
	private isReplaceVisible = false;
	private areDetailsVisible = false;
	private isVisible = false;
	private listRows = 1;
	private readonly viewport = new ListViewport();

	private results: SearchResults | undefined;
	/** Szukanie albo zamiana w toku. */
	private running: CancellationTokenSource | undefined;
	private searching: Promise<void> = Promise.resolve();
	private typingTimer: NodeJS.Timeout | undefined;
	private readonly documentTimers = new Map<TextDocument, NodeJS.Timeout>();
	private message: { readonly text: string; readonly isError: boolean } | undefined;

	constructor(
		private readonly services: EditorServices,
		private readonly textSearch: TextSearch,
		private readonly host: SearchViewHost,
	) {
		super();
		const createInput = (field: Field): TextInput => this._register(new TextInput(services, PLACEHOLDERS[field]));
		this.inputs = {
			find: createInput('find'),
			replace: createInput('replace'),
			includes: createInput('includes'),
			excludes: createInput('excludes'),
		};
		for (const field of FIELDS) {
			const input = this.inputs[field];
			this._register(input.onDidChange(() => (field === 'replace' ? this.updateReplacement() : this.searchSoon())));
			this._register(input.editor.onDidChange(() => this.didChange.fire()));
			this._register(input.onWillFocus(() => this.focusClicked(field)));
		}
		this.highlights = this._register(new SearchHighlights(() => host.documents()));
		this._register(host.onDidOpenDocument(document => this.track(document)));
		this._register({
			dispose: () => {
				clearTimeout(this.typingTimer);
				this.running?.dispose(true);
				for (const timer of this.documentTimers.values()) {
					clearTimeout(timer);
				}
			},
		});
	}

	//#region Fokus
	get focusedInput(): TerminalCodeEditor | undefined {
		return isField(this.stop) ? this.inputs[this.stop].editor : undefined;
	}
	get pageSize(): number {
		return this.listRows;
	}

	/** Wyróżnienia w plikach znikają razem z widokiem. */
	setVisible(isVisible: boolean): void {
		if (this.isVisible !== isVisible) {
			this.isVisible = isVisible;
			this.updateHighlights();
		}
	}

	/** Zaczyna wyszukiwanie. `text` to zaznaczenie z edytora. */
	start({ text, showReplace }: { readonly text: string | undefined; readonly showReplace: boolean }): void {
		this.isReplaceVisible = showReplace;
		if (text) {
			this.inputs.find.value = this.toggles.isRegex ? escapeRegExpCharacters(text) : text;
		}
		this.focusStop('find');
	}

	/** Ogranicza wyszukiwanie do podanego katalogu, np. `./src`. */
	searchIn(folder: string): void {
		this.areDetailsVisible ||= folder !== '';
		this.inputs.includes.value = folder;
		this.focusStop('find');
	}

	async focusNextInput(): Promise<void> {
		const inputs = this.stops.filter(isField),
			next = inputs[inputs.indexOf(this.stop as Field) + 1];
		if (next) {
			this.focusStop(next);
		} else {
			await this.focusResults();
		}
	}
	focusPreviousInput(): void {
		const inputs = this.stops.filter(isField),
			index = this.stop === 'results' ? inputs.length : inputs.indexOf(this.stop as Field);
		this.focusStop(inputs[Math.max(0, index - 1)]!);
	}
	async focusResults(): Promise<void> {
		await this.whenSearched();
		if (this.results?.items.length) {
			this.focusStop('results');
		}
	}

	private get stops(): readonly Stop[] {
		return [
			'toggleReplace',
			'find',
			'matchCase',
			'wholeWord',
			'isRegex',
			...(this.isReplaceVisible ? (['replace', 'preserveCase', 'replaceAll'] as const) : []),
			'toggleDetails',
			...(this.areDetailsVisible ? (['includes', 'excludes', 'useExcludes'] as const) : []),
			...(this.results?.items.length ? (['results'] as const) : []),
		];
	}

	private focusStop(stop: Stop): void {
		this.stop = stop;
		if (isField(stop)) {
			this.inputs[stop].select();
		}
		this.didChange.fire();
	}

	/** Kliknięcie samo ustawia kursor w polu, więc nie zaznacza jego treści. */
	private focusClicked(stop: Stop): void {
		this.host.focus();
		this.stop = stop;
		this.didChange.fire();
	}
	private buttonTarget(stop: Stop): MouseTarget {
		return { press: () => this.focusClicked(stop), click: () => this.press(stop) };
	}

	/** Fokus nie może zostać na czymś, czego już nie widać. */
	private keepFocusVisible(): void {
		if (!this.stops.includes(this.stop)) {
			this.focusStop('find');
		}
	}
	//#endregion

	handleInput(event: InputEvent): boolean {
		const isInput = isField(this.stop);
		if (event.type === 'key' && event.key === 'enter' && isInput && !event.ctrl && !event.alt && !event.shift) {
			this.search();
			return true;
		}
		// Na liście klawisze obsługują polecenia, a nie przyciski.
		const action = formAction(event, !isInput && this.stop !== 'results');
		if (action === 'next' || action === 'previous') {
			const { stops } = this,
				delta = action === 'next' ? 1 : -1;
			this.focusStop(stops[(stops.indexOf(this.stop) + delta + stops.length) % stops.length]!);
		} else if (action === 'press') {
			this.press(this.stop);
		}
		return action !== undefined;
	}

	private press(stop: Stop): void {
		if (stop === 'toggleReplace') {
			this.toggleReplace();
		} else if (stop === 'toggleDetails') {
			this.toggleDetails(false);
		} else if (stop === 'replaceAll') {
			void this.replaceAll().catch(error => this.host.reportError(error.message));
		} else if (stop !== 'results' && !isField(stop)) {
			this.toggle(stop);
		}
	}

	toggle(option: Toggle): void {
		this.toggles[option] = !this.toggles[option];
		if (option === 'preserveCase') {
			this.updateReplacement();
		} else {
			this.search();
		}
		this.didChange.fire();
	}

	toggleReplace(isVisible = !this.isReplaceVisible): void {
		this.isReplaceVisible = isVisible;
		this.keepFocusVisible();
		this.didChange.fire();
	}

	toggleDetails(moveFocus = true): void {
		this.areDetailsVisible = !this.areDetailsVisible;
		if (moveFocus) {
			this.focusStop(this.areDetailsVisible ? 'includes' : 'find');
		}
		this.didChange.fire();
	}

	updateContextKeys(hasFocus: boolean): void {
		const { contextKeys } = this.services,
			isListFocused = hasFocus && this.stop === 'results',
			focused = isListFocused ? this.results?.focused : undefined;
		SearchContext.SearchViewVisibleKey.bindTo(contextKeys).set(this.isVisible);
		SearchContext.SearchViewFocusedKey.bindTo(contextKeys).set(hasFocus);
		SearchContext.InputBoxFocusedKey.bindTo(contextKeys).set(hasFocus && isField(this.stop));
		SearchContext.SearchInputBoxFocusedKey.bindTo(contextKeys).set(hasFocus && this.stop === 'find');
		SearchContext.ReplaceInputBoxFocusedKey.bindTo(contextKeys).set(hasFocus && this.stop === 'replace');
		SearchContext.ReplaceActiveKey.bindTo(contextKeys).set(this.isReplaceVisible);
		SearchContext.HasSearchResults.bindTo(contextKeys).set(this.results !== undefined && this.results.items.length > 0);
		SearchContext.SearchResultListFocusedKey.bindTo(contextKeys).set(isListFocused);
		SearchContext.FirstMatchFocusKey.bindTo(contextKeys).set(focused !== undefined && focused === this.results?.items[0]);
		SearchContext.FileMatchOrMatchFocusKey.bindTo(contextKeys).set(focused !== undefined);
		SearchContext.FileFocusKey.bindTo(contextKeys).set(focused instanceof FileResult);
		SearchContext.MatchFocusKey.bindTo(contextKeys).set(focused instanceof Match);
		SearchStateKey.bindTo(contextKeys).set(this.running ? SearchUIState.Searching : SearchUIState.Idle);
	}

	//#region Lista wyników
	move(delta: number): void {
		this.changeList(results => results.move(delta));
	}
	scroll(lines: number): void {
		this.viewport.scroll(lines);
		this.didChange.fire();
	}
	collapseOrFocusParent(): void {
		this.changeList(results => results.collapseOrFocusParent());
	}
	expandOrFocusChild(): void {
		this.changeList(results => results.expandOrFocusChild());
	}
	setAllExpanded(isExpanded: boolean): void {
		this.changeList(results => results.allFiles.forEach(file => results.setExpanded(file, isExpanded)));
	}
	/** Plik wybranego wiersza. */
	get focusedFile(): URI | undefined {
		const item = this.results?.focused;
		return (item instanceof Match ? item.file : item)?.resource;
	}
	/** Wybrany wiersz jako tekst, a plik razem z trafieniami. */
	get focusedText(): string {
		return resultsText(this.results?.focused ? [this.results.focused] : []);
	}
	get allText(): string {
		return resultsText(this.results?.allFiles ?? []);
	}
	dismiss(): void {
		this.changeList(results => results.focused && results.remove(results.focused));
		this.keepFocusVisible();
	}

	/** Otwiera wybrane trafienie, a dla pliku pierwsze. */
	async openFocused(moveFocus: boolean): Promise<void> {
		await this.openItem(this.results?.focused, moveFocus);
	}
	/** Spacja: otwiera trafienie bez przenoszenia fokusu, a plik zwija lub rozwija. */
	async toggleOrPreviewFocused(): Promise<void> {
		const item = this.results?.focused;
		if (item instanceof FileResult) {
			this.changeList(results => results.setExpanded(item, !item.isExpanded));
		} else {
			await this.openItem(item, false);
		}
	}
	async openNext(delta: 1 | -1): Promise<void> {
		await this.whenSearched();
		await this.openItem(this.results?.moveToMatch(delta), true);
	}

	private async openItem(item: ResultItem | undefined, moveFocus: boolean): Promise<void> {
		const match = item instanceof FileResult ? item.matches[0] : item;
		if (match) {
			await this.host.open(match.file.resource, match.range(), moveFocus);
			this.updateHighlights();
		}
	}

	private changeList(change: (results: SearchResults) => unknown): void {
		if (this.results) {
			change(this.results);
			this.viewport.follow();
			this.updateHighlights();
			this.didChange.fire();
		}
	}

	/** Jak w VS Code: kliknięcie pokazuje trafienie, a podwójne przenosi do niego fokus. Plik zwija się i rozwija. */
	private itemTarget(item: ResultItem): MouseTarget {
		return {
			press: ({ button }) => {
				this.changeList(results => results.focus(item));
				this.focusClicked('results');
				if (button === 'right') {
					this.host.showMenu();
				}
			},
			click: ({ clicks }) => {
				const isOpening = clicks > 1 && item instanceof Match,
					action = isOpening ? this.openItem(item, true) : this.toggleOrPreviewFocused();
				void this.host.navigate(action).catch(error => this.host.reportError(error.message));
			},
		};
	}
	//#endregion

	//#region Szukanie
	/** Szuka od razu; poprzednie wyszukiwanie przerywa. */
	search(): void {
		this.searching = this.run().catch(error => this.fail(error.message));
	}

	cancel(): void {
		this.running?.cancel();
	}

	clear(): void {
		this.inputs.find.value = '';
		this.inputs.replace.value = '';
		this.inputs.includes.value = '';
		this.inputs.excludes.value = '';
		this.search();
		this.keepFocusVisible();
	}

	private searchSoon(): void {
		clearTimeout(this.typingTimer);
		this.typingTimer = setTimeout(() => this.search(), TYPING_DELAY_MS);
	}

	/** Czeka na wyniki dla tego, co jest teraz w polach. */
	private async whenSearched(): Promise<void> {
		if (this.typingTimer) {
			this.search();
		}
		await this.searching;
	}

	private async run(): Promise<void> {
		clearTimeout(this.typingTimer);
		this.typingTimer = undefined;
		this.running?.dispose(true);
		this.running = undefined;
		this.message = undefined;
		const { find, includes, excludes } = this.inputs;
		if (!find.value) {
			this.show(undefined);
			return;
		}
		if (this.toggles.isRegex) {
			// Jak w VS Code: ten sam wzorzec musi zrozumieć ripgrep i silnik JavaScriptu, który liczy zamianę.
			new RegExp(find.value, 'u');
		}
		const results = new SearchResults(
			this.textSearch.createQuery({
				pattern: find.value,
				isRegExp: this.toggles.isRegex,
				isCaseSensitive: this.toggles.matchCase,
				isWordMatch: this.toggles.wholeWord,
				includes: includes.value.trim(),
				excludes: excludes.value.trim(),
				useExcludeSettings: this.toggles.useExcludes,
			}),
		);
		const running = (this.running = new CancellationTokenSource());
		const revealTimer = setTimeout(() => this.show(results), REVEAL_DELAY_MS);
		let message: string | undefined;
		try {
			this.didChange.fire();
			const {
				limitHit,
				isIncomplete,
				messages: notes,
			} = await this.textSearch.search(results.query, running.token, file => {
				results.add(file);
				this.didChange.fire();
			});
			results.isIncomplete = isIncomplete;
			const summary = results.items.length ? [] : [messages.noResults(includes.value.trim(), excludes.value.trim())];
			message = [...summary, ...(this.host.folder() ? [] : [messages.NO_FOLDER]), ...(limitHit ? [messages.LIMIT_HIT] : []), ...notes].join(
				' ',
			);
		} catch (error) {
			if (this.running !== running) {
				return;
			}
			if (!isCancellationError(error)) {
				throw error;
			}
			message = results.items.length ? undefined : messages.CANCELED;
		} finally {
			clearTimeout(revealTimer);
			// Nowsze wyszukiwanie ma już własny stan i nie może dostać tych wyników.
			if (this.running === running) {
				this.running = undefined;
				this.message = message ? { text: message, isError: false } : undefined;
				this.show(results);
			}
		}
	}

	private show(results: SearchResults | undefined): void {
		this.results = results;
		this.viewport.reset();
		this.updateReplacement();
		this.updateHighlights();
		this.keepFocusVisible();
	}

	private fail(message: string): void {
		this.show(undefined);
		this.message = { text: message, isError: true };
		this.didChange.fire();
	}

	/** Pilnuje, żeby wyniki w otwartym pliku odpowiadały jego treści. */
	private track(document: TextDocument): void {
		const file = this.results?.fileAt(document.uri);
		if (file) {
			const found = this.textSearch.searchDocument(this.results!.query, document);
			// Składnia wyrażeń ripgrepa jest bogatsza, więc brak trafień nie znaczy, że plik ich nie ma.
			if (found.length) {
				this.results!.refresh(file, found);
			}
			this.updateHighlights();
		}
		const listeners = new DisposableStore();
		listeners.add(
			document.editor.model.onDidChangeContent(() => {
				clearTimeout(this.documentTimers.get(document));
				this.documentTimers.set(
					document,
					setTimeout(() => this.refresh(document), DOCUMENT_DELAY_MS),
				);
			}),
		);
		listeners.add(
			document.editor.model.onWillDispose(() => {
				clearTimeout(this.documentTimers.get(document));
				this.documentTimers.delete(document);
				listeners.dispose();
			}),
		);
	}

	private refresh(document: TextDocument): void {
		this.documentTimers.delete(document);
		const { results } = this,
			file = results?.fileAt(document.uri);
		if (results && file) {
			results.refresh(file, this.textSearch.searchDocument(results.query, document));
			this.updateHighlights();
			this.keepFocusVisible();
			this.didChange.fire();
		}
	}

	private updateHighlights(): void {
		this.highlights.update(this.isVisible ? this.results : undefined);
	}
	//#endregion

	//#region Zamiana
	private updateReplacement(): void {
		if (this.results) {
			this.results.replaceString = this.inputs.replace.value;
			this.results.preserveCase = this.toggles.preserveCase;
		}
		this.didChange.fire();
	}

	/** Zamienia wybrane trafienie albo wszystkie w wybranym pliku. Otwiera ten plik, więc zmianę można cofnąć. */
	async replaceFocused(): Promise<void> {
		const { results } = this,
			item = results?.focused;
		if (!results || !item || !this.isReplaceVisible) {
			return;
		}
		const file = item instanceof Match ? item.file : item,
			matches = item instanceof Match ? [item] : item.matches;
		if (!(await this.host.open(file.resource, matches[0]?.range(), false))) {
			return;
		}
		this.reportSkipped(matches.length - (await this.replace(results, file, matches)));
		this.keepFocusVisible();
		if (results.focused instanceof Match) {
			await this.openItem(results.focused, false);
		}
		this.updateHighlights();
	}

	async replaceAll(): Promise<void> {
		await this.whenSearched();
		const { results } = this;
		if (!results?.items.length || !this.isReplaceVisible) {
			return;
		}
		const files = [...results.allFiles],
			count = results.matchCount,
			text = this.inputs.replace.value;
		const question = messages.replaceQuestion(count, files.length, text);
		if ((await this.host.ask(question, messages.REPLACE_DETAIL, ['Replace', 'Cancel'])) !== 'Replace') {
			return;
		}
		const running = (this.running = new CancellationTokenSource());
		const failures: string[] = [];
		let replacedCount = 0,
			replacedFiles = 0,
			skippedCount = 0;
		for (const [index, file] of files.entries()) {
			if (running.token.isCancellationRequested) {
				break;
			}
			this.message = { text: messages.replacing(index, files.length), isError: false };
			this.didChange.fire();
			const matches = file.matches;
			try {
				const done = await this.replace(results, file, matches);
				replacedCount += done;
				replacedFiles += done ? 1 : 0;
				skippedCount += matches.length - done;
			} catch (error) {
				failures.push(`${file.resource.path}: ${error.message}`);
			}
		}
		if (this.running === running) {
			this.running = undefined;
			const summary = messages.replaced(replacedCount, replacedFiles, text);
			this.message = { text: results.isIncomplete ? `${summary} ${messages.MORE_TO_REPLACE}` : summary, isError: false };
		}
		if (failures.length) {
			this.host.reportError(`Failed to replace in ${failures.length} of ${files.length} files. ${failures[0]}`);
		}
		this.reportSkipped(skippedCount);
		this.updateHighlights();
		this.keepFocusVisible();
		this.didChange.fire();
	}

	/** Zwraca liczbę zamienionych. W otwartym pliku zmienia edytor i zapisuje go, a pozostałe zmienia na dysku. */
	private async replace(results: SearchResults, file: FileResult, matches: readonly Match[]): Promise<number> {
		const byReplacement = new Map(matches.map(match => [match.replacement, match])),
			replacements = [...byReplacement.keys()];
		const document = this.host.documents().find(({ uri }) => uri.path === file.resource.path);
		const applied = document ? document.replace(replacements) : await replaceOnDisk(file.resource, replacements, this.host.files);
		if (document && applied.length) {
			await this.host.save(document);
		}
		results.remove(...applied.map(replacement => byReplacement.get(replacement)!));
		return applied.length;
	}

	private reportSkipped(count: number): void {
		if (count > 0) {
			this.host.reportError(messages.skipped(count));
		}
	}
	//#endregion

	//#region Rysowanie
	render(width: number, rows: number, hasFocus: boolean): RenderedView {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND);
		const lines: FormRow[] = [
			this.titleLine(width, hasFocus),
			this.fieldLine(width, hasFocus, 'find', ['matchCase', 'wholeWord', 'isRegex'], this.isReplaceVisible ? '⌄' : '›'),
			...(this.isReplaceVisible ? [this.fieldLine(width, hasFocus, 'replace', ['preserveCase', 'replaceAll'])] : []),
			...(this.areDetailsVisible
				? [this.fieldLine(width, hasFocus, 'includes', []), this.fieldLine(width, hasFocus, 'excludes', ['useExcludes'])]
				: []),
			...this.messageLines(width),
		];
		this.listRows = Math.max(1, rows - lines.length);
		const y = lines.findIndex(({ cursor }) => cursor !== undefined);
		return {
			rows: [...lines.map(({ row }) => fit(row, width, bg)), ...this.resultLines(width, hasFocus)].slice(0, rows),
			cursor: y < 0 ? undefined : { x: lines[y]!.cursor!, y },
		};
	}

	private titleLine(width: number, hasFocus: boolean): FormRow {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND),
			title: Span = { text: ' SEARCH', fg: theme.color('sideBarTitle.foreground'), bg };
		const isOn = this.areDetailsVisible;
		return {
			row: [
				...fit([title], width - 2, bg),
				{
					text: '…',
					fg: theme.color(isOn ? 'inputOption.activeForeground' : FOREGROUND, BACKGROUND),
					bg: isOn ? theme.color('inputOption.activeBackground', BACKGROUND) : bg,
					selected: isOn,
					target: this.buttonTarget('toggleDetails'),
				},
			],
			cursor: hasFocus && this.stop === 'toggleDetails' ? width - 2 : undefined,
		};
	}

	private fieldLine(width: number, hasFocus: boolean, field: Field, buttons: readonly (Toggle | 'replaceAll')[], chevron = ' '): FormRow {
		const { theme } = this.services;
		const { row, cursor } = formRow(theme, {
			width: width - 2,
			background: BACKGROUND,
			foreground: FOREGROUND,
			input: this.inputs[field],
			hasInputFocus: hasFocus && this.stop === field,
			buttons: buttons.map((button): FormButton => ({
				label: LABELS[button],
				isOn: button !== 'replaceAll' && this.toggles[button],
				hasFocus: hasFocus && this.stop === button,
				target: this.buttonTarget(button),
			})),
		});
		const isChevronFocused = hasFocus && field === 'find' && this.stop === 'toggleReplace';
		return {
			row: [
				{
					text: chevron,
					fg: theme.color(FOREGROUND),
					bg: theme.color(BACKGROUND),
					...(field === 'find' ? { target: this.buttonTarget('toggleReplace') } : {}),
				},
				...row,
			],
			cursor: isChevronFocused ? 0 : cursor === undefined ? undefined : cursor + 1,
		};
	}

	private messageLines(width: number): FormRow[] {
		const { theme } = this.services,
			{ results, message } = this,
			count = results?.items.length ? messages.resultCount(results.matchCount, results.allFiles.length) : undefined;
		// Wielokropek mówi, że wyników może jeszcze przybyć.
		const summary = message?.isError ? undefined : this.running && !message ? (count ? `${count}...` : messages.SEARCHING) : count;
		const text = [summary, message?.text].filter(Boolean).join('. ');
		if (!text) {
			return [];
		}
		const fg = theme.color(message?.isError ? 'errorForeground' : 'descriptionForeground', BACKGROUND);
		return wrap(sanitize(text), width - 2)
			.slice(0, MAX_MESSAGE_ROWS)
			.map(line => ({ row: [{ text: ` ${line}`, fg, bg: theme.color(BACKGROUND) }], cursor: undefined }));
	}

	private resultLines(width: number, hasFocus: boolean): Row[] {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND),
			items = this.results?.items ?? [],
			focused = this.results?.focused;
		const top = this.viewport.update(focused ? items.indexOf(focused) : -1, this.listRows, items.length);
		const root = this.host.folder()?.path.replace(/\/?$/, '/');
		return Array.from({ length: this.listRows }, (_, y) => {
			const item = items[top + y];
			if (!item) {
				return fit([], width, bg);
			}
			const { path } = (item instanceof Match ? item.file : item).resource,
				directory = path.slice(0, path.lastIndexOf('/'));
			const row = resultRow(theme, width, item, {
				isFocused: item === focused,
				hasListFocus: hasFocus && this.stop === 'results',
				directory: root && `${directory}/`.startsWith(root) ? directory.slice(root.length) : directory || '/',
				showsReplacement: this.isReplaceVisible && this.inputs.replace.value !== '',
			});
			return withTarget(row, this.itemTarget(item));
		});
	}
	//#endregion
}

const isField = (stop: Stop): stop is Field => Object.hasOwn(PLACEHOLDERS, stop);
