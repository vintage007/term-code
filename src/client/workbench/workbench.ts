import { MAX_TERMINAL_CLIPBOARD_BYTES, PRESERVE_TIMEOUT_MS } from '../../shared/limits.js';
import { CommandsRegistry, Disposable, toDisposable, type IDisposable, type URI } from '../../upstream/editor.js';
import type { FileChangesEvent } from '../../upstream/remote.js';
import { serverUri, type ServerConnection } from '../connection.js';
import { SaveConflictError, TextDocument } from '../editor/document.js';
import { Languages } from '../editor/languages.js';
import { createEditorServices, type EditorServices } from '../editor/services.js';
import type { InputEvent, KeyEvent } from '../terminal/input.js';
import type { Row } from '../terminal/screen.js';
import type { Terminal } from '../terminal/terminal.js';
import { Theme } from '../theme.js';
import { registerWorkbenchCommands } from './commands.js';
import { Explorer } from './explorer.js';
import { Keybindings } from './keybindings.js';
import * as views from './views.js';

const MAX_SIDE_WIDTH = 30,
	SIDE_SHARE = 0.38;
const EDITOR_HEADER_ROWS = 2,
	STATUS_ROWS = 1;
const MIN_COLUMNS = 30,
	MIN_ROWS = 8;
const NOTIFICATION_MS = 10_000;
/** Dłużej nawigacja nie wstrzymuje klawiszy, żeby zawieszony dysk nie zablokował programu. */
const NAVIGATION_WAIT_MS = 1_000;
const MAX_NOTIFICATION_WIDTH = 60,
	MAX_DIALOG_WIDTH = 64;

type Part = 'editor' | 'explorer';
interface OpenDialog extends views.DialogState {
	focusedButton: number;
	readonly answer: (button: string | undefined) => void;
}

/** Okno programu: układ, fokus, otwarte pliki i polecenia. */
export class Workbench extends Disposable {
	explorer: Explorer | undefined;

	private readonly services: EditorServices;
	private readonly keybindings: Keybindings;
	private languages!: Languages;
	private readonly documents: TextDocument[] = [];
	private readonly opening = new Map<string, Promise<TextDocument | undefined>>();
	private readonly fileWatchers = new Map<TextDocument, IDisposable>();
	/** Od ostatnio używanego; po zamknięciu karty wraca się do poprzedniej, jak w VS Code. */
	private history: TextDocument[] = [];
	private focusedPart: Part = 'editor';
	private isSideBarVisible = false;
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
		this.services = createEditorServices(
			theme,
			() => this.active && { editor: this.active.editor.asCodeEditor, focused: this.hasEditorFocus },
			message => this.notify('info', message),
		);
		registerWorkbenchCommands(this);
		this.keybindings = new Keybindings(this.services.contextKeys);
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
	get explorerRows(): number {
		return Math.max(1, this.bodyRows - views.SIDE_BAR_HEADER_ROWS);
	}
	private get hasEditorFocus(): boolean {
		return this.focusedPart === 'editor' && !this.dialog;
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
			this.isSideBarVisible = true;
			this.focusedPart = 'explorer';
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
		this.fileWatchers.get(document)?.dispose();
		this.fileWatchers.delete(document);
		document.dispose();
		if (!this.documents.length && this.isSideBarVisible) {
			this.focusedPart = 'explorer';
		}
		this.requestRender();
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
		if (!this.explorer) {
			return;
		}
		this.isSideBarVisible = !this.isSideBarVisible;
		this.focusedPart = this.isSideBarVisible ? 'explorer' : 'editor';
		this.requestRender();
	}

	focusExplorer(): void {
		if (this.explorer) {
			this.isSideBarVisible = true;
			this.focusedPart = 'explorer';
			this.requestRender();
		}
	}
	focusEditor(): void {
		this.focusedPart = 'editor';
		this.requestRender();
	}
	focusOtherPart(): void {
		if (this.focusedPart === 'explorer') {
			this.focusEditor();
		} else {
			this.focusExplorer();
		}
	}

	async expandFocused(): Promise<void> {
		if (this.explorer) {
			await this.navigate(this.explorer.expandOrFocusChild());
		}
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

	copy(): void {
		if (!this.active) {
			return;
		}
		const { viewModel } = this.active.editor;
		const { sourceText } = viewModel.getPlainTextToCopy(viewModel.getSelections(), true, false);
		this.clipboard = Array.isArray(sourceText) ? sourceText.join('\n') : sourceText;
		if (Buffer.byteLength(this.clipboard) > MAX_TERMINAL_CLIPBOARD_BYTES) {
			this.notify('info', 'The selection is too large for the terminal clipboard. You can still paste it inside term-code.');
		} else if (this.clipboard) {
			this.terminal.copyToClipboard(this.clipboard);
		}
	}

	cut(): void {
		this.copy();
		this.active!.editor.trigger('keyboard', 'cut', undefined);
	}

	paste(text = this.clipboard): void {
		this.active?.editor.trigger('keyboard', 'paste', { text });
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

	private async openFile(uri: URI, moveFocus = true): Promise<void> {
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
	}

	private async loadDocument(uri: URI): Promise<TextDocument | undefined> {
		try {
			const document = await TextDocument.open(uri, this.connection.files, this.services, this.languages);
			document.editor.hasTextFocus = () => this.hasEditorFocus && this.active === document;
			document.editor.onDidChange(() => this.requestRender());
			document.onDidChangeState(() => this.requestRender());
			this.fileWatchers.set(document, this.connection.files.watch(uri, { recursive: false, excludes: [] }));
			// Nowa karta pojawia się za aktywną.
			this.documents.splice(this.active ? this.documents.indexOf(this.active) + 1 : this.documents.length, 0, document);
			return document;
		} catch (error) {
			this.fail(`Unable to open '${uri.path.slice(uri.path.lastIndexOf('/') + 1)}': ${error.message}`);
			return undefined;
		}
	}

	private activate(document: TextDocument, moveFocus: boolean): void {
		this.history = [document, ...this.history.filter(candidate => candidate !== document)];
		if (moveFocus) {
			this.focusedPart = 'editor';
		}
		void this.explorer?.reveal(document.uri);
		this.requestRender();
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
			if (this.navigation) {
				this.isWaiting = true;
				await Promise.race([this.navigation, new Promise(resolve => setTimeout(resolve, NAVIGATION_WAIT_MS))]);
				this.navigation = undefined;
				this.isWaiting = false;
			}
			this.handleInput(this.inputQueue.shift()!);
		}
		this.requestRender();
	}

	private navigate<T>(action: Promise<T>): Promise<T> {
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
		} else if (event.type === 'key') {
			this.handleKey(event);
		} else if (event.type === 'text' || event.type === 'paste') {
			this.keybindings.cancelChord();
			if (!this.hasEditorFocus) {
				return;
			}
			// Terminal wysyła wklejone końce linii jako powrót karetki.
			if (event.type === 'paste') {
				this.paste(event.text.replace(/\r\n?/g, '\n'));
			} else {
				this.active?.editor.trigger('keyboard', 'type', { text: event.text });
			}
		}
	}

	private handleKey(event: KeyEvent): void {
		this.updateContextKeys();
		const resolution = this.keybindings.resolve(event);
		if (resolution.kind === 'command') {
			this.runCommand(resolution.id, resolution.args);
		} else if (resolution.kind === 'chord') {
			this.statusMessage = `(${resolution.label}) was pressed. Waiting for second key of chord...`;
		} else if (!resolution.wasChord && event.key === 'enter' && this.hasEditorFocus) {
			this.active?.editor.trigger('keyboard', 'type', { text: '\n' });
		}
	}

	private runCommand(id: string, args: unknown): void {
		const command = CommandsRegistry.getCommand(id);
		if (!command) {
			return;
		}
		try {
			void Promise.resolve(this.services.instantiation.invokeFunction(command.handler, args)).catch(error => this.fail(error.message));
		} catch (error) {
			this.fail(error.message);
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
			isExplorerFocused = this.focusedPart === 'explorer';
		contextKeys.createKey<boolean>('filesExplorerFocus', false).set(isExplorerFocused);
		contextKeys.createKey<boolean>('listFocus', false).set(isExplorerFocused);
		contextKeys.createKey<boolean>('sideBarVisible', false).set(this.isSideBarVisible);
		contextKeys.createKey<boolean>('notificationToastsVisible', false).set(this.notifications.length > 0);
		if (this.active) {
			this.active.editor.updateContextKeys(this.hasEditorFocus);
		} else {
			for (const key of ['editorTextFocus', 'editorFocus', 'textInputFocus']) {
				contextKeys.createKey<boolean>(key, false).set(false);
			}
		}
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
		const sideWidth = this.isSideBarVisible ? Math.min(MAX_SIDE_WIDTH, Math.floor(columns * SIDE_SHARE)) : 0;
		const editorX = views.ACTIVITY_WIDTH + sideWidth,
			editorWidth = columns - editorX,
			editorRows = this.bodyRows - EDITOR_HEADER_ROWS;
		put(0, 0, views.activityBar(theme, this.bodyRows, this.isSideBarVisible));
		if (this.explorer && sideWidth) {
			put(views.ACTIVITY_WIDTH, 0, this.renderSideBar(this.explorer, sideWidth));
		}

		let cursor: { x: number; y: number } | undefined;
		if (this.active) {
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
			this.active.editor.layout(editorWidth, editorRows);
			const view = this.active.editor.render(this.hasEditorFocus);
			put(editorX, EDITOR_HEADER_ROWS, view.rows);
			cursor = view.cursor && { x: editorX + view.cursor.x, y: EDITOR_HEADER_ROWS + view.cursor.y };
		} else {
			put(
				editorX,
				0,
				views.welcome(theme, editorWidth, this.bodyRows, [
					['Show Explorer', this.keybindings.label('workbench.view.explorer')],
					['Toggle Side Bar', this.keybindings.label('workbench.action.toggleSidebarVisibility')],
					['Quit', this.keybindings.label('workbench.action.quit')],
				]),
			);
		}
		screen.put(0, this.bodyRows, views.statusBar(theme, columns, this.statusMessage, this.statusItems()));

		if (this.notifications[0]) {
			const { severity, message } = this.notifications[0],
				width = Math.min(MAX_NOTIFICATION_WIDTH, columns - 4),
				box = views.notification(theme, width, severity, message);
			put(columns - width - 1, this.bodyRows - box.length, box);
		}
		if (this.dialog) {
			const width = Math.min(MAX_DIALOG_WIDTH, columns - 4),
				box = views.dialog(theme, width, this.dialog);
			put(Math.floor((columns - width) / 2), Math.max(0, Math.floor((rows - box.length) / 3)), box);
		}
		this.terminal.draw(cursor);
	}

	private renderSideBar(explorer: Explorer, width: number): Row[] {
		const { items, focused } = explorer,
			index = items.indexOf(focused!),
			visible = this.explorerRows;
		if (index >= 0) {
			this.explorerScrollTop = Math.min(index, Math.max(this.explorerScrollTop, index - visible + 1));
		}
		this.explorerScrollTop = Math.max(0, Math.min(this.explorerScrollTop, items.length - visible));
		return views.sideBar(this.theme, this.bodyRows, width, {
			title: explorer.root.name,
			items,
			focusedItem: focused,
			activePath: this.active?.uri.path,
			hasFocus: this.focusedPart === 'explorer' && !this.dialog,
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
