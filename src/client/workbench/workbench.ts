import { MAX_TERMINAL_CLIPBOARD_BYTES, PRESERVE_TIMEOUT_MS } from '../../shared/limits.js';
import { getSelectionSearchString } from '../../upstream/commands.js';
import {
	CommandsRegistry,
	Disposable,
	EditorContextKeys,
	EditorOption,
	Emitter,
	toDisposable,
	type IDialogService,
	type IDisposable,
	type URI,
} from '../../upstream/editor.js';
import {
	QuickInputHideReason,
	type ICommandService,
	type IKeybindingService,
	type IRange,
	type QuickPickFocus,
} from '../../upstream/quickInput.js';
import type { FileChangesEvent } from '../../upstream/remote.js';
import { serverUri, type ServerConnection } from '../connection.js';
import type { TerminalCodeEditor } from '../editor/codeEditor.js';
import { SaveConflictError, TextDocument } from '../editor/document.js';
import { carryFind } from '../editor/find.js';
import { Languages } from '../editor/languages.js';
import type { RenderedView } from '../editor/renderer.js';
import { createEditorServices, type EditorServices } from '../editor/services.js';
import { TerminalPanel } from '../panel/terminalPanel.js';
import { SearchView } from '../search/searchView.js';
import { TextSearch } from '../search/textSearch.js';
import { characterKey, type InputEvent, type KeyEvent } from '../terminal/input.js';
import type { Row } from '../terminal/screen.js';
import type { Terminal } from '../terminal/terminal.js';
import { Theme } from '../theme.js';
import { CommandPalette } from './commandPalette.js';
import { COMMAND_PALETTE_PREFIX, COMMANDS_SKIPPING_SHELL, registerWorkbenchCommands } from './commands.js';
import { Explorer } from './explorer.js';
import { Keybindings } from './keybindings.js';
import type { ListView } from './list.js';
import { registerQuickAccess } from './quickAccess.js';
import { QuickInput } from './quickInput.js';
import { QuickOpen } from './quickOpen.js';
import * as views from './views.js';

const MIN_SIDE_WIDTH = 30,
	SIDE_SHARE = 0.25,
	/** W wąskim terminalu edytor zawsze ma więcej miejsca niż pasek boczny. */
	MAX_SIDE_SHARE = 0.38;
const MIN_PANEL_ROWS = 5,
	PANEL_SHARE = 0.35;
const EDITOR_HEADER_ROWS = 2,
	STATUS_ROWS = 1;
const MIN_COLUMNS = 30,
	MIN_ROWS = 8;
const NOTIFICATION_MS = 10_000;
/** Dłużej nawigacja nie wstrzymuje klawiszy, żeby zawieszony dysk nie zablokował programu. */
const NAVIGATION_WAIT_MS = 1_000;
/** Tyle ostatnio otwartych plików pamięta szybkie otwieranie, jak w VS Code. */
const MAX_RECENT_FILES = 200;
const MAX_NOTIFICATION_WIDTH = 60,
	MAX_DIALOG_WIDTH = 64;

type Part = 'editor' | 'panel' | 'sideBar';
type SideBarView = 'explorer' | 'search';
const ACTIVITY_ICONS: Record<SideBarView, string> = { explorer: '≡', search: '⌕' };
interface OpenDialog extends views.DialogState {
	focusedButton: number;
	readonly answer: (button: string | undefined) => void;
}

/** Okno programu: układ, fokus, otwarte pliki i polecenia. */
export class Workbench extends Disposable {
	explorer: Explorer | undefined;
	readonly search: SearchView;
	readonly panel: TerminalPanel;

	private readonly services: EditorServices;
	private readonly keybindings: Keybindings;
	private readonly quickInput: QuickInput;
	private languages!: Languages;
	private readonly documents: TextDocument[] = [];
	private readonly didOpenDocument = this._register(new Emitter<TextDocument>());
	private readonly opening = new Map<string, Promise<TextDocument | undefined>>();
	private readonly fileWatchers = new Map<TextDocument, IDisposable>();
	/** Od ostatnio używanego; po zamknięciu karty wraca się do poprzedniej, jak w VS Code. */
	private history: TextDocument[] = [];
	/** Od ostatnio używanego, razem z zamkniętymi. */
	private recentFiles: URI[] = [];
	private focusedPart: Part = 'editor';
	private isSideBarVisible = false;
	private isPanelVisible = false;
	private isPanelMaximized = false;
	private sideBarView: SideBarView = 'explorer';
	private explorerScrollTop = 0;
	private dialog: OpenDialog | undefined;
	private notifications: { readonly severity: views.Severity; readonly message: string }[] = [];
	private notificationTimer: NodeJS.Timeout | undefined;
	private statusMessage = '';
	private clipboard = '';
	private scheduledRender: NodeJS.Immediate | undefined;
	private readonly inputQueue: InputEvent[] = [];
	private navigation: Promise<unknown> | undefined;
	private isWaiting = false;

	private constructor(
		private readonly terminal: Terminal,
		private readonly connection: ServerConnection,
		private readonly theme: Theme,
		private readonly exit: () => void,
	) {
		super();
		this.services = createEditorServices(theme, {
			activeEditor: () => this.active?.editor,
			focusedInput: () => this.focusedInput,
			focusEditor: () => this.setFocus('editor'),
			quickInput: () => this.quickInput.service,
			notify: message => this.notify('info', message),
			showStatus: message => this.showStatus(message),
		});
		registerWorkbenchCommands(this);
		this.keybindings = new Keybindings(this.services.contextKeys);
		this.quickInput = this._register(new QuickInput(this.services));
		this._register(this.quickInput.onDidChange(() => this.requestRender()));
		this._register(this.registerQuickAccess());
		this.search = this._register(this.createSearch());
		this._register(this.search.onDidChange(() => this.requestRender()));
		this.panel = this._register(
			new TerminalPanel(theme, connection, {
				folder: () => this.explorer?.root.uri.path,
				reportError: message => this.fail(message),
				closed: () => this.hidePanel(),
			}),
		);
		this._register(this.panel.onDidChange(() => this.requestRender()));
		terminal.onInput = events => {
			this.inputQueue.push(...events);
			void this.drainInput();
		};
		terminal.onResize = () => this.render();
		this._register(connection.files.onDidFilesChange(event => this.refreshDocuments(event)));
		this._register(
			toDisposable(() => {
				clearImmediate(this.scheduledRender);
				clearTimeout(this.notificationTimer);
			}),
		);
	}

	static async create(terminal: Terminal, connection: ServerConnection, exit: () => void): Promise<Workbench> {
		const workbench = new Workbench(terminal, connection, await Theme.load(), exit);
		const { languages, languageConfigurations, theme } = workbench.services;
		workbench.languages = workbench._register(
			await Languages.register(languages, languageConfigurations, theme, message => workbench.notify('error', message)),
		);
		return workbench;
	}

	get active(): TextDocument | undefined {
		return this.history[0];
	}
	/** Lista z fokusem: drzewo plików albo wyniki wyszukiwania. */
	get list(): ListView | undefined {
		return this.sideBarView === 'search' ? this.search : this.explorer;
	}
	/** Klawisze trafiają do edytora albo do jego okna szukania. */
	private get hasEditorFocus(): boolean {
		return this.focusedPart === 'editor' && !this.dialog && !this.quickInput.isVisible;
	}
	private get hasSideBarFocus(): boolean {
		return this.focusedPart === 'sideBar' && !this.dialog && !this.quickInput.isVisible;
	}
	private get hasPanelFocus(): boolean {
		return this.focusedPart === 'panel' && !this.dialog && !this.quickInput.isVisible;
	}
	private get hasSearchFocus(): boolean {
		return this.hasSideBarFocus && this.sideBarView === 'search';
	}
	/** Edytor albo pole tekstowe, do którego trafia pisanie. */
	private get focusedInput(): TerminalCodeEditor | undefined {
		if (this.dialog) {
			return undefined;
		}
		return this.quickInput.focusedInput ?? (this.hasSearchFocus ? this.search.focusedInput : this.focusedEditorInput);
	}
	private get focusedEditorInput(): TerminalCodeEditor | undefined {
		return this.focusedPart === 'editor' ? this.active?.editor.focusedInput : undefined;
	}
	private get bodyRows(): number {
		return this.terminal.rows - STATUS_ROWS;
	}

	/** Otwiera katalog albo plik podany przy uruchomieniu. */
	open(path: string): Promise<void> {
		return this.navigate(this.openInitial(path));
	}

	private async openInitial(path: string): Promise<void> {
		const uri = serverUri(path),
			stat = await this.connection.files.stat(uri).catch(() => undefined);
		if (stat?.isDirectory) {
			this.explorer = this._register(new Explorer(uri, this.connection.files, error => this.notify('error', error.message)));
			this._register(this.explorer.onDidChange(() => this.requestRender()));
			this.showSideBar('explorer');
			await this.explorer.expand(this.explorer.root);
		} else {
			await this.openFile(uri);
		}
		this.requestRender();
	}

	async showRecoveredFiles(): Promise<void> {
		for (const { file, copy } of await this.connection.recovery('take', undefined)) {
			this.notify('info', `Unsaved content of ${file} from a previous session was kept in ${copy}`);
		}
	}

	/** Zachowuje niezapisane zmiany, gdy program kończy się bez zgody użytkownika, np. po zerwaniu SSH. */
	async preserveUnsaved(): Promise<void> {
		const saves = this.documents
			.filter(document => document.isDirty)
			.map(({ uri, text }) => this.connection.recovery('preserve', { file: uri.path, content: text }));
		await Promise.race([Promise.allSettled(saves), new Promise(resolve => setTimeout(resolve, PRESERVE_TIMEOUT_MS))]);
	}

	serverStopped(): void {
		this.notify('error', 'The term-code server has stopped. Copy your unsaved changes and restart term-code.');
	}

	//#region Polecenia
	async save(document = this.active): Promise<boolean> {
		if (!document) {
			return true;
		}
		try {
			await document.save();
		} catch (error) {
			return error instanceof SaveConflictError
				? await this.resolveConflict(document)
				: this.fail(`Failed to save '${document.name}': ${error.message}`);
		}
		return true;
	}

	async saveAll(): Promise<void> {
		for (const document of this.documents.filter(candidate => candidate.isDirty)) {
			await this.save(document);
		}
	}

	async revert(document = this.active): Promise<void> {
		await document?.revert().catch(error => this.fail(error.message));
	}

	async closeEditor(document = this.active): Promise<boolean> {
		if (!document) {
			return true;
		}
		if (document.isDirty) {
			const answer = await this.ask(
				`Do you want to save the changes you made to ${document.name}?`,
				"Your changes will be lost if you don't save them.",
				['Save', "Don't Save", 'Cancel'],
			);
			if (answer === 'Save' ? !(await this.save(document)) : answer !== "Don't Save") {
				return false;
			}
		}
		this.documents.splice(this.documents.indexOf(document), 1);
		this.history = this.history.filter(candidate => candidate !== document);
		carryFind(document.editor, this.active?.editor);
		if (this.active) {
			this.rememberFile(this.active.uri);
		}
		this.fileWatchers.get(document)?.dispose();
		this.fileWatchers.delete(document);
		document.dispose();
		this.setFocus(!this.documents.length && this.isSideBarVisible ? 'sideBar' : this.focusedPart);
		return true;
	}

	switchEditor(delta: number): void {
		const count = this.documents.length;
		if (count) {
			this.activate(this.documents[(this.documents.indexOf(this.active!) + delta + count) % count]!, true);
		}
	}

	openEditorAt(index: number): void {
		if (this.documents[index]) {
			this.activate(this.documents[index], true);
		}
	}

	toggleSideBar(): void {
		if (this.isSideBarVisible) {
			this.isSideBarVisible = false;
			this.search.setVisible(false);
			this.setFocus('editor');
		} else {
			this.focusSideBar();
		}
	}

	focusSideBar(): void {
		// Bez otwartego katalogu nie ma drzewa plików, ale wyszukiwanie w otwartych plikach działa.
		if (this.explorer || this.sideBarView !== 'explorer') {
			this.showSideBar(this.sideBarView);
		}
	}
	/** Jak w VS Code, z eksploratora ten sam skrót wraca do edytora. */
	toggleExplorerFocus(): void {
		if (this.hasSideBarFocus && this.sideBarView === 'explorer') {
			this.focusEditor();
		} else if (this.explorer) {
			this.showSideBar('explorer');
		}
	}
	showSearch(): void {
		this.showSideBar('search');
	}
	private showSideBar(view: SideBarView): void {
		this.sideBarView = view;
		this.isSideBarVisible = true;
		this.search.setVisible(view === 'search');
		this.setFocus('sideBar');
	}
	focusEditor(): void {
		if (this.active) {
			this.active.editor.focus();
		} else {
			this.setFocus('editor');
		}
	}
	/** Obchodzi widoczne części okna w kolejności z VS Code. Gdy widać tylko edytor, pokazuje pasek boczny. */
	focusNextPart(delta: 1 | -1): void {
		const parts: Part[] = ['editor'];
		if (this.isPanelVisible) {
			parts.push('panel');
		}
		if (this.isSideBarVisible || parts.length === 1) {
			parts.push('sideBar');
		}
		const next = parts[(parts.indexOf(this.focusedPart) + delta + parts.length) % parts.length];
		if (next === 'sideBar') {
			this.focusSideBar();
		} else if (next === 'panel') {
			this.showPanel();
		} else {
			this.focusEditor();
		}
	}

	async expandInList(): Promise<void> {
		await this.navigate(Promise.resolve(this.list?.expandOrFocusChild()));
	}
	/** Spacja: pokazuje pozycję, a fokus zostaje na liście. */
	async previewInList(): Promise<void> {
		await (this.sideBarView === 'search' ? this.navigate(this.search.toggleOrPreviewFocused()) : this.openFocused(false));
	}

	async openFocused(moveFocus: boolean): Promise<void> {
		const item = this.explorer?.focused;
		if (!item) {
			return;
		}
		if (!item.isDirectory) {
			await this.navigate(this.openFile(item.uri, moveFocus));
		} else if (item.isExpanded) {
			this.explorer!.collapse(item);
		} else {
			await this.navigate(this.explorer!.expand(item));
		}
	}

	async quit(): Promise<void> {
		for (const document of this.documents.filter(candidate => candidate.isDirty)) {
			this.activate(document, true);
			if (!(await this.closeEditor(document))) {
				return;
			}
		}
		this.exit();
	}

	//#region Panel z terminalem
	showPanel(): void {
		this.isPanelVisible = true;
		this.layoutPanel();
		this.panel.ensureTerminal();
		this.setFocus('panel');
	}
	private hidePanel(): void {
		this.isPanelVisible = false;
		this.isPanelMaximized = false;
		if (this.focusedPart === 'panel') {
			this.setFocus('editor');
		}
		this.requestRender();
	}
	togglePanel(): void {
		if (this.isPanelVisible) {
			this.hidePanel();
		} else {
			this.showPanel();
		}
	}
	/** Terminal bez fokusu najpierw go dostaje, więc ten sam skrót otwiera terminal, wraca do niego i go chowa. */
	toggleTerminal(): void {
		if (this.hasPanelFocus) {
			this.hidePanel();
		} else {
			this.showPanel();
		}
	}
	toggleMaximizedPanel(): void {
		this.isPanelMaximized = !this.isPanelMaximized;
		this.showPanel();
	}
	createTerminal(): void {
		this.isPanelVisible = true;
		this.layoutPanel();
		this.panel.create();
		this.setFocus('panel');
	}
	/** Wkleja tekst skopiowany w programie. */
	pasteIntoTerminal(): void {
		this.showPanel();
		this.panel.paste(this.clipboard);
	}
	private get panelRows(): number {
		if (!this.isPanelVisible) {
			return 0;
		}
		if (this.isPanelMaximized) {
			return this.bodyRows;
		}
		return Math.min(this.bodyRows - EDITOR_HEADER_ROWS - 1, Math.max(MIN_PANEL_ROWS, Math.floor(this.bodyRows * PANEL_SHARE)));
	}
	private get sideWidth(): number {
		const { columns } = this.terminal;
		return this.isSideBarVisible
			? Math.min(Math.max(MIN_SIDE_WIDTH, Math.floor(columns * SIDE_SHARE)), Math.floor(columns * MAX_SIDE_SHARE))
			: 0;
	}
	private get editorX(): number {
		return views.ACTIVITY_WIDTH + this.sideWidth;
	}
	private layoutPanel(): void {
		this.panel.layout(this.terminal.columns - this.editorX, this.panelRows);
	}
	//#endregion

	//#region Wyszukiwanie w projekcie
	/** Szukany tekst zaczyna od zaznaczenia w edytorze, jak w VS Code. */
	findInFiles(showReplace: boolean): void {
		const editor = this.active?.editor.asCodeEditor;
		this.search.start({ text: (editor && getSelectionSearchString(editor, 'single', true)) ?? undefined, showReplace });
		this.showSearch();
	}
	findInFolder(): void {
		const { explorer } = this,
			item = explorer?.focused;
		if (explorer && item) {
			const folder = item.isDirectory ? item.uri : item.parent!.uri;
			this.search.searchIn(folder.path === explorer.root.uri.path ? '' : `./${this.pathSegments(folder).join('/')}`);
			this.showSearch();
		}
	}
	openSearchResult(delta: 1 | -1): Promise<void> {
		return this.navigate(this.search.openNext(delta));
	}
	openSearchItem(moveFocus: boolean): Promise<void> {
		return this.navigate(this.search.openFocused(moveFocus));
	}
	replaceSearchItem(): Promise<void> {
		return this.navigate(this.search.replaceFocused());
	}
	focusSearchResults(): Promise<void> {
		this.showSearch();
		return this.navigate(this.search.focusResults());
	}
	private createSearch(): SearchView {
		const host = { folder: () => this.explorer?.root.uri, documents: () => this.documents };
		return new SearchView(this.services, this._register(new TextSearch(host, this.connection)), {
			...host,
			files: this.connection.files,
			onDidOpenDocument: this.didOpenDocument.event,
			open: (uri, range, moveFocus) => this.openListedFile(uri, range, moveFocus),
			save: document => this.save(document),
			ask: (message, detail, buttons) => this.ask(message, detail, buttons),
			reportError: message => this.fail(message),
		});
	}
	//#endregion

	//#region Lista wyboru
	/** Otwiera listę dla podanego przedrostka, np. `>` dla palety poleceń. */
	showQuickAccess(prefix: string): void {
		this.quickInput.quickAccess.show(prefix);
	}
	moveInQuickInput(focus: QuickPickFocus): Promise<void> {
		return this.navigate(this.quickInput.focus(focus));
	}
	acceptQuickInput(): Promise<void> {
		return this.navigate(this.quickInput.accept());
	}
	closeQuickInput(): void {
		this.quickInput.cancel();
	}
	//#endregion

	/** Kopiuje z edytora albo pola tekstowego. Z palety poleceń dotyczy aktywnej karty. */
	copy(): void {
		const editor = this.clipboardTarget;
		if (!editor) {
			return;
		}
		const { viewModel } = editor,
			copiesWholeLine = editor.getOption(EditorOption.emptySelectionClipboard);
		const { sourceText } = viewModel.getPlainTextToCopy(viewModel.getSelections(), copiesWholeLine, false);
		const text = Array.isArray(sourceText) ? sourceText.join('\n') : sourceText;
		if (!text) {
			return;
		}
		this.clipboard = text;
		if (Buffer.byteLength(this.clipboard) > MAX_TERMINAL_CLIPBOARD_BYTES) {
			this.notify('info', 'The selection is too large for the terminal clipboard. You can still paste it inside term-code.');
		} else {
			this.terminal.copyToClipboard(this.clipboard);
		}
	}

	cut(): void {
		this.copy();
		this.clipboardTarget?.trigger('keyboard', 'cut', undefined);
	}

	paste(text = this.clipboard): void {
		this.clipboardTarget?.trigger('keyboard', 'paste', { text });
	}

	private get clipboardTarget(): TerminalCodeEditor | undefined {
		return this.focusedInput ?? this.active?.editor;
	}

	hideNotification(): void {
		this.notifications.shift();
		this.scheduleNotificationEnd();
		this.requestRender();
	}
	//#endregion

	private notify(severity: views.Severity, message: string): void {
		this.notifications.push({ severity, message });
		if (this.notifications.length === 1) {
			this.scheduleNotificationEnd();
		}
		this.requestRender();
	}

	private fail(message: string): false {
		this.notify('error', message);
		return false;
	}

	private scheduleNotificationEnd(): void {
		clearTimeout(this.notificationTimer);
		if (this.notifications.length) {
			this.notificationTimer = setTimeout(() => this.hideNotification(), NOTIFICATION_MS);
		}
	}

	private async resolveConflict(document: TextDocument): Promise<boolean> {
		const answer = await this.ask(
			`Failed to save '${document.name}': The content of the file is newer.`,
			'Do you want to overwrite the file with your changes, or discard them and load the file from disk?',
			['Overwrite', 'Revert', 'Cancel'],
		);
		try {
			if (answer === 'Overwrite') {
				await document.save({ overwrite: true });
				return true;
			}
			if (answer === 'Revert') {
				await document.revert();
				return true;
			}
		} catch (error) {
			return this.fail(`Failed to save '${document.name}': ${error.message}`);
		}
		return false;
	}

	/** Pokazuje okno i czeka na wybór. Escape oznacza brak odpowiedzi. */
	private ask(message: string, detail: string, buttons: readonly string[]): Promise<string | undefined> {
		return new Promise(resolve => {
			this.dialog = {
				message,
				detail,
				buttons,
				focusedButton: 0,
				answer: button => {
					this.dialog = undefined;
					this.requestRender();
					resolve(button);
				},
			};
			this.requestRender();
		});
	}

	/** Otwiera plik wybrany z listy; ta mogła powstać, zanim ktoś go usunął. */
	private async openListedFile(uri: URI, range: IRange | undefined, moveFocus = true): Promise<TextDocument | undefined> {
		if (!(await this.isFile(uri))) {
			this.recentFiles = this.recentFiles.filter(file => file.path !== uri.path);
			this.fail(`Unable to open '${uri.path.slice(uri.path.lastIndexOf('/') + 1)}': File not found`);
			return undefined;
		}
		const document = await this.openFile(uri, moveFocus);
		if (document && range) {
			const { editor } = document,
				target = editor.model.validateRange(range);
			editor.setSelection(target);
			editor.revealRangeInCenter(target);
		}
		return document;
	}

	private async isFile(uri: URI): Promise<boolean> {
		const stat = await this.connection.files.stat(uri).catch(() => undefined);
		// Otwarty plik mógł jeszcze nie powstać na dysku.
		return stat ? stat.isFile : this.documents.some(document => document.uri.path === uri.path);
	}

	private async openFile(uri: URI, moveFocus = true): Promise<TextDocument | undefined> {
		const key = uri.toString();
		let document = this.documents.find(candidate => candidate.uri.toString() === key);
		if (!document) {
			const opening = this.opening.get(key) ?? this.loadDocument(uri).finally(() => this.opening.delete(key));
			this.opening.set(key, opening);
			document = await opening;
		}
		if (document) {
			this.activate(document, moveFocus);
		}
		return document;
	}

	private async loadDocument(uri: URI): Promise<TextDocument | undefined> {
		try {
			const document = await TextDocument.open(uri, this.connection.files, this.services, this.languages);
			document.editor.onDidChange(() => this.requestRender());
			document.onDidChangeState(() => this.requestRender());
			this.fileWatchers.set(document, this.connection.files.watch(uri, { recursive: false, excludes: [] }));
			// Nowa karta pojawia się za aktywną.
			this.documents.splice(this.active ? this.documents.indexOf(this.active) + 1 : this.documents.length, 0, document);
			this.didOpenDocument.fire(document);
			return document;
		} catch (error) {
			this.fail(`Unable to open '${uri.path.slice(uri.path.lastIndexOf('/') + 1)}': ${error.message}`);
			return undefined;
		}
	}

	private activate(document: TextDocument, moveFocus: boolean): void {
		const previous = this.active;
		this.history = [document, ...this.history.filter(candidate => candidate !== document)];
		this.rememberFile(document.uri);
		if (previous && previous !== document) {
			carryFind(previous.editor, document.editor);
		}
		if (moveFocus) {
			document.editor.focus();
		}
		void this.explorer?.reveal(document.uri);
		this.requestRender();
	}

	/** Przeniesienie fokusu zamyka listę wyboru, jak w VS Code. */
	private setFocus(part: Part): void {
		// Powiększony panel zasłania edytor, więc fokus w edytorze przywraca zwykły układ.
		this.isPanelMaximized &&= part !== 'editor';
		this.quickInput.cancel(QuickInputHideReason.Blur);
		this.focusedPart = part;
		this.requestRender();
	}

	private registerQuickAccess(): IDisposable {
		const { services, connection } = this;
		const commands = {
			executeCommand: (id: string, ...args: unknown[]) => this.executeCommand(id, ...args),
		} as unknown as ICommandService;
		const keybindings = { lookupKeybinding: (id: string) => this.keybindings.lookup(id) } as unknown as IKeybindingService;
		const dialogs = { error: async (message: string, detail?: string) => this.fail(detail ? `${message}: ${detail}` : message) };
		const palette = this._register(new CommandPalette(services, keybindings, commands, dialogs as unknown as IDialogService));
		const quickOpen = this._register(
			new QuickOpen({
				folder: () => this.explorer?.root.uri,
				recentFiles: () => this.recentFiles,
				open: (file, range) => void this.navigate(this.openListedFile(file, range)).catch(error => this.fail(error.message)),
				isFile: path => this.isFile(serverUri(path)),
				fileUri: serverUri,
				search: (folder, pattern, cacheKey, token) => connection.search('files', { folder: folder.path, pattern, cacheKey }, token),
				forget: cacheKey => connection.search('forgetFiles', cacheKey).catch(() => undefined),
				reportError: message => this.fail(message),
			}),
		);
		return registerQuickAccess([
			{
				prefix: COMMAND_PALETTE_PREFIX,
				contextKey: 'inCommandsPicker',
				placeholder: 'Type the name of a command to run.',
				provider: palette,
			},
			{
				prefix: '',
				contextKey: 'inFilesPicker',
				placeholder: 'Search files by name (append : to go to line or > to run a command)',
				provider: quickOpen,
			},
		]);
	}

	private rememberFile(uri: URI): void {
		this.recentFiles = [uri, ...this.recentFiles.filter(file => file.path !== uri.path)].slice(0, MAX_RECENT_FILES);
	}

	private refreshDocuments(event: FileChangesEvent): void {
		for (const document of this.documents) {
			if (event.affects(document.uri)) {
				void document.refresh().catch(error => this.fail(error.message));
			}
		}
	}

	//#region Klawiatura
	/**
	 * Klawisze naciśnięte w trakcie rozwijania katalogu lub otwierania pliku czekają na wynik, bo dotyczą nowego widoku.
	 * Pisanie w edytorze nigdy nie czeka na serwer.
	 */
	private async drainInput(): Promise<void> {
		if (this.isWaiting) {
			return;
		}
		while (this.inputQueue.length) {
			// Zatwierdzenie pozycji listy może zacząć następną nawigację, np. otwieranie pliku.
			while (this.navigation) {
				const { navigation } = this;
				this.isWaiting = true;
				await Promise.race([navigation, new Promise(resolve => setTimeout(resolve, NAVIGATION_WAIT_MS))]);
				if (this.navigation === navigation) {
					this.navigation = undefined;
				}
				this.isWaiting = false;
			}
			this.handleInput(this.inputQueue.shift()!);
		}
		this.requestRender();
	}

	/** Następne klawisze poczekają na wynik, bo dotyczą nowego widoku. */
	navigate<T>(action: Promise<T>): Promise<T> {
		const navigation = (this.navigation = action
			.catch(() => undefined)
			.then(() => {
				if (this.navigation === navigation) {
					this.navigation = undefined;
				}
			}));
		return action;
	}

	private handleInput(event: InputEvent): void {
		this.statusMessage = '';
		if (this.dialog) {
			if (event.type === 'key') {
				this.handleDialogKey(event);
			}
		} else if (this.hasEditorFocus && this.active?.editor.header?.handleInput(event)) {
			this.keybindings.cancelChord();
			this.requestRender();
		} else if (this.hasSearchFocus && !this.keybindings.isChordPending && this.search.handleInput(event)) {
			this.requestRender();
		} else if (this.hasPanelFocus && event.type === 'text' && !this.keybindings.isChordPending) {
			this.panel.type(event.text);
		} else if (this.hasPanelFocus && event.type === 'paste') {
			this.keybindings.cancelChord();
			this.panel.paste(event.text);
		} else if (event.type === 'key') {
			this.handleKey(event);
		} else if (event.type === 'text' && (this.keybindings.isChordPending || !this.focusedInput)) {
			this.handleCharacterKey(event.text);
		} else if (event.type === 'text' || event.type === 'paste') {
			this.keybindings.cancelChord();
			const { focusedInput } = this;
			// Terminal wysyła wklejone końce linii jako powrót karetki.
			if (event.type === 'paste') {
				focusedInput?.trigger('keyboard', 'paste', { text: event.text.replace(/\r\n?/g, '\n') });
			} else {
				focusedInput?.trigger('keyboard', 'type', { text: event.text });
			}
		}
	}

	/** Znak jest klawiszem, a nie tekstem, gdy kończy dwuczęściowy skrót albo nie ma pola, do którego mógłby trafić. */
	private handleCharacterKey(text: string): void {
		const [char, ...rest] = Array.from(text);
		if (rest.length) {
			// Reszta może już być tekstem albo dotyczyć widoku, który otworzy pierwszy znak.
			this.inputQueue.unshift({ type: 'text', text: rest.join('') });
		}
		this.handleKey(characterKey(char!));
	}

	private handleKey(event: KeyEvent): void {
		this.updateContextKeys();
		const resolution = this.keybindings.resolve(event);
		if (resolution.kind === 'command') {
			if (this.hasPanelFocus && !COMMANDS_SKIPPING_SHELL.has(resolution.id) && this.panel.sendKey(event)) {
				return;
			}
			void this.executeCommand(resolution.id, resolution.args).catch(error => this.fail(error.message));
		} else if (resolution.kind === 'chord') {
			this.statusMessage = `(${resolution.label}) was pressed. Waiting for second key of chord...`;
		} else if (resolution.failedChord) {
			this.statusMessage = `The key combination (${resolution.failedChord}) is not a command.`;
		} else if (this.hasPanelFocus) {
			this.panel.sendKey(event);
		} else if (event.key === 'enter' && this.focusedInput?.isSimpleWidget === false) {
			this.focusedInput.trigger('keyboard', 'type', { text: '\n' });
		}
	}

	/** Wykonuje polecenie ze skrótu albo z palety. */
	private async executeCommand(id: string, ...args: unknown[]): Promise<void> {
		const command = CommandsRegistry.getCommand(id);
		if (!command) {
			return;
		}
		// Z palety: jej zamknięcie zmieniło fokus, a od niego zależą warunki polecenia.
		this.updateContextKeys();
		const result: unknown = this.services.instantiation.invokeFunction(command.handler, ...args);
		if (result instanceof Promise) {
			// Szukanie przenosi fokus asynchronicznie, choć na nic nie czeka. Następny klawisz ma trafić już w nowe miejsce.
			if (!this.navigation) {
				void this.navigate(Promise.race([result, new Promise(resolve => setImmediate(resolve))])).catch(() => undefined);
			}
			await result;
		}
	}

	private handleDialogKey({ key, shift }: KeyEvent): void {
		const dialog = this.dialog!,
			count = dialog.buttons.length;
		if (key === 'escape') {
			dialog.answer(undefined);
		} else if (key === 'enter') {
			dialog.answer(dialog.buttons[dialog.focusedButton]);
		} else if (key === 'left' || (key === 'tab' && shift)) {
			dialog.focusedButton = (dialog.focusedButton + count - 1) % count;
		} else if (key === 'right' || key === 'tab') {
			dialog.focusedButton = (dialog.focusedButton + 1) % count;
		}
	}

	private updateContextKeys(): void {
		const { contextKeys } = this.services,
			isExplorerFocused = this.hasSideBarFocus && this.sideBarView === 'explorer';
		contextKeys.createKey<boolean>('filesExplorerFocus', false).set(isExplorerFocused);
		contextKeys.createKey<boolean>('listFocus', false).set(isExplorerFocused || (this.hasSearchFocus && !this.search.focusedInput));
		this.search.updateContextKeys(this.hasSearchFocus);
		contextKeys.createKey<boolean>('terminalFocus', false).set(this.hasPanelFocus);
		contextKeys.createKey<boolean>('sideBarVisible', false).set(this.isSideBarVisible);
		contextKeys.createKey<boolean>('notificationToastsVisible', false).set(this.notifications.length > 0);
		contextKeys.createKey<boolean>('editorIsOpen', false).set(this.active !== undefined);
		EditorContextKeys.textInputFocus.bindTo(contextKeys).set(this.focusedInput !== undefined);
		this.quickInput.updateContextKeys();
		if (this.active) {
			this.active.editor.updateContextKeys(this.hasEditorFocus);
		} else {
			EditorContextKeys.editorTextFocus.bindTo(contextKeys).set(false);
			EditorContextKeys.focus.bindTo(contextKeys).set(false);
		}
	}

	private showStatus(message: string): void {
		this.statusMessage = message;
		this.requestRender();
	}
	//#endregion

	//#region Rysowanie
	private requestRender(): void {
		this.scheduledRender ??= setImmediate(() => {
			this.scheduledRender = undefined;
			this.render();
		});
	}

	private render(): void {
		const { screen, columns, rows } = this.terminal,
			{ theme } = this;
		const put = (x: number, y: number, lines: readonly Row[]): void => lines.forEach((line, i) => screen.put(x, y + i, line));
		if (columns < MIN_COLUMNS || rows < MIN_ROWS) {
			screen.put(0, 0, [{ text: 'Terminal too small', fg: theme.color('editor.foreground'), bg: theme.color('editor.background') }]);
			this.terminal.draw(undefined);
			return;
		}
		const { sideWidth, editorX, panelRows } = this,
			editorWidth = columns - editorX,
			editorAreaRows = this.bodyRows - panelRows;
		const activities = Object.entries(ACTIVITY_ICONS).map(([view, icon]) => ({
			icon,
			isActive: this.isSideBarVisible && view === this.sideBarView,
		}));
		put(0, 0, views.activityBar(theme, this.bodyRows, activities));

		let cursor: { x: number; y: number } | undefined;
		if (sideWidth) {
			const view = this.renderSideBar(sideWidth - views.SIDE_BAR_BORDER_WIDTH);
			put(views.ACTIVITY_WIDTH, 0, views.withSideBarBorder(theme, view.rows));
			cursor = view.cursor && { x: views.ACTIVITY_WIDTH + view.cursor.x, y: view.cursor.y };
		}
		if (!editorAreaRows) {
			// Powiększony panel zajmuje miejsce edytora.
		} else if (this.active) {
			screen.put(
				editorX,
				0,
				views.tabs(
					theme,
					editorWidth,
					this.documents.map(document => ({ name: document.name, isActive: document === this.active, isDirty: document.isDirty })),
				),
			);
			screen.put(editorX, 1, views.breadcrumbs(theme, editorWidth, this.pathSegments(this.active.uri)));
			this.active.editor.layout(editorWidth, editorAreaRows - EDITOR_HEADER_ROWS);
			const view = this.active.editor.render(this.hasEditorFocus);
			put(editorX, EDITOR_HEADER_ROWS, view.rows);
			cursor ??= view.cursor && { x: editorX + view.cursor.x, y: EDITOR_HEADER_ROWS + view.cursor.y };
		} else {
			put(
				editorX,
				0,
				views.welcome(theme, editorWidth, editorAreaRows, [
					['Show All Commands', this.keybindings.label('workbench.action.showCommands')],
					['Go to File', this.keybindings.label('workbench.action.quickOpen')],
					['Find in Files', this.keybindings.label('workbench.action.findInFiles')],
					['Toggle Terminal', this.keybindings.label('workbench.action.terminal.toggleTerminal')],
					['Show Explorer', this.keybindings.label('workbench.view.explorer')],
					['Toggle Side Bar', this.keybindings.label('workbench.action.toggleSidebarVisibility')],
					['Quit', this.keybindings.label('workbench.action.quit')],
				]),
			);
		}
		if (panelRows) {
			this.layoutPanel();
			const view = this.panel.render(this.hasPanelFocus);
			put(editorX, editorAreaRows, view.rows);
			cursor ??= view.cursor && { x: editorX + view.cursor.x, y: editorAreaRows + view.cursor.y };
		}
		screen.put(0, this.bodyRows, views.statusBar(theme, columns, this.statusMessage, this.statusItems()));

		if (this.notifications[0]) {
			const { severity, message } = this.notifications[0],
				width = Math.min(MAX_NOTIFICATION_WIDTH, columns - 4),
				box = views.notification(theme, width, severity, message);
			put(columns - width - 1, this.bodyRows - box.length, box);
		}
		const quickInput = this.quickInput.render(columns, rows);
		if (quickInput) {
			put(quickInput.x, 0, quickInput.rows);
			cursor = quickInput.cursor && { x: quickInput.x + quickInput.cursor.x, y: quickInput.cursor.y };
		}
		if (this.dialog) {
			const width = Math.min(MAX_DIALOG_WIDTH, columns - 4),
				box = views.dialog(theme, width, this.dialog);
			put(Math.floor((columns - width) / 2), Math.max(0, Math.floor((rows - box.length) / 3)), box);
		}
		this.terminal.draw(cursor);
	}

	private renderSideBar(width: number): RenderedView {
		if (this.sideBarView === 'search') {
			return this.search.render(width, this.bodyRows, this.hasSearchFocus);
		}
		return { rows: this.explorer ? this.renderExplorer(this.explorer, width) : [], cursor: undefined };
	}

	private renderExplorer(explorer: Explorer, width: number): Row[] {
		const { items, focused } = explorer,
			index = items.indexOf(focused!);
		explorer.pageSize = Math.max(1, this.bodyRows - views.SIDE_BAR_HEADER_ROWS);
		this.explorerScrollTop = views.scrollTopFor(index, this.explorerScrollTop, explorer.pageSize, items.length);
		return views.sideBar(this.theme, this.bodyRows, width, {
			title: explorer.root.name,
			items,
			focusedItem: focused,
			activePath: this.active?.uri.path,
			hasFocus: this.hasSideBarFocus,
			scrollTop: this.explorerScrollTop,
		});
	}

	private pathSegments(uri: URI): string[] {
		const root = this.explorer?.root.uri.path.replace(/\/?$/, '/');
		return (root && uri.path.startsWith(root) ? uri.path.slice(root.length) : uri.path.slice(1)).split('/');
	}

	private statusItems(): string[] {
		if (!this.active) {
			return [];
		}
		const { editor } = this.active,
			position = editor.getPosition(),
			{ model } = editor,
			{ insertSpaces, tabSize, indentSize } = model.getOptions();
		const selections = editor.getSelections(),
			selected = selections.reduce((sum, selection) => sum + model.getValueLengthInRange(selection), 0);
		return [
			selections.length > 1
				? `${selections.length} selections`
				: `Ln ${position.lineNumber}, Col ${position.column}${selected ? ` (${selected} selected)` : ''}`,
			insertSpaces ? `Spaces: ${indentSize}` : `Tab Size: ${tabSize}`,
			'UTF-8',
			model.getEOL() === '\n' ? 'LF' : 'CRLF',
			this.services.languages.getLanguageName(model.getLanguageId()) ?? model.getLanguageId(),
		];
	}
	//#endregion
}
