import { MAX_TERMINAL_CLIPBOARD_BYTES, PRESERVE_TIMEOUT_MS } from '../../shared/limits.js';
import type { GitChange, GitCommit } from '../../shared/protocol.js';
import { getSelectionSearchString, MenuId } from '../../upstream/commands.js';
import {
	CommandsRegistry,
	Disposable,
	EditorContextKeys,
	EditorExtensionsRegistry,
	EditorOption,
	Emitter,
	isCancellationError,
	MutableDisposable,
	toDisposable,
	URI,
	type IDialogService,
	type IDisposable,
} from '../../upstream/editor.js';
import { QuickInputHideReason, raceTimeout, type ICommandService, type IRange, type QuickPickFocus } from '../../upstream/quickInput.js';
import type { KeybindingsEditingService } from '../../upstream/keybindings.js';
import { FileChangeType, FileSystemProviderCapabilities, Schemas, type FileChangesEvent } from '../../upstream/remote.js';
import type { ILogService } from '../../upstream/log.js';
import { parseExcludeExpression } from '../../upstream/settings.js';
import { ActionLog } from '../actionLog.js';
import { serverUri, type ServerConnection } from '../connection.js';
import { DiffEditor, type DiffSource } from '../diff/diffEditor.js';
import type { TerminalCodeEditor } from '../editor/codeEditor.js';
import { nameOf, SaveConflictError, TextDocument, type WrittenCopy } from '../editor/document.js';
import { applyFileAssociations } from '../editor/fileAssociations.js';
import { carryFind } from '../editor/find.js';
import { Languages } from '../editor/languages.js';
import type { RenderedView } from '../editor/renderer.js';
import { createEditorServices, type EditorServices } from '../editor/services.js';
import { FileDialogs } from '../files/fileDialogs.js';
import { FileOperations } from '../files/fileOperations.js';
import { createKeybindingsEditing } from '../keybindings/keybindingsEditing.js';
import { KeybindingsEditor, updateKeybindingsContextKeys } from '../keybindings/keybindingsEditor.js';
import { UserKeybindings } from '../keybindings/userKeybindings.js';
import { BAR_MENUS, MenuBar } from '../menu/menuBar.js';
import { menu, TITLE_BAR_ROWS, titleBar, type TitleBarMenu } from '../menu/renderer.js';
import { TerminalPanel } from '../panel/terminalPanel.js';
import { BranchActions } from '../scm/branchActions.js';
import { CommitActions } from '../scm/commitActions.js';
import { CommitRow } from '../scm/commitList.js';
import { CredentialPrompts } from '../scm/credentialPrompts.js';
import { GitActions, type CommitOptions } from '../scm/gitActions.js';
import type { GitHost } from '../scm/gitHost.js';
import { GitRepository } from '../scm/gitRepository.js';
import { CANCEL, type Question } from '../scm/messages.js';
import { RemoteActions } from '../scm/remoteActions.js';
import { SourceControlView } from '../scm/sourceControlView.js';
import { gitStatusItems } from '../scm/statusItems.js';
import { TimelineCommit, TimelineView } from '../scm/timelineView.js';
import { SearchView } from '../search/searchView.js';
import { fileSearchScope, TextSearch } from '../search/textSearch.js';
import { COLOR_THEME, registerThemeSetting, type AutoSaveMode } from '../settings/schema.js';
import { Settings } from '../settings/settings.js';
import type { SettingsOwner } from '../settings/settingsFile.js';
import { characterKey, type InputEvent, type KeyEvent } from '../terminal/input.js';
import {
	MouseDispatcher,
	type HoverEvent,
	type MouseEvent,
	type MouseHit,
	type MouseTarget,
	type Point,
	type WheelEvent,
} from '../terminal/mouse.js';
import { rowWidth, withTarget, type Row } from '../terminal/screen.js';
import type { Terminal } from '../terminal/terminal.js';
import { DEFAULT_THEME, Theme } from '../theme.js';
import { ActivityHover, ActivityTarget } from './activityHover.js';
import { AutoSave } from './autoSave.js';
import { CommandPalette } from './commandPalette.js';
import { COMMAND_PALETTE_PREFIX, COMMANDS_SKIPPING_SHELL, registerWorkbenchCommands } from './commands.js';
import { Explorer, folderOf, isInFolder, type ExplorerExcludes, type ExplorerItem } from './explorer.js';
import { ExplorerItemMouse } from './explorerMouse.js';
import { Keybindings } from './keybindings.js';
import type { ListView } from './list.js';
import { registerQuickAccess } from './quickAccess.js';
import { QuickInput } from './quickInput.js';
import { QuickOpen } from './quickOpen.js';
import { TabMouse, TabPlace } from './tabMouse.js';
import { pickTheme } from './themePicker.js';
import * as views from './views.js';

const MIN_SIDE_WIDTH = 30,
	SIDE_SHARE = 0.25,
	/** In a narrow terminal the editor always has more space than the side bar. */
	MAX_SIDE_SHARE = 0.38;
const MIN_PANEL_ROWS = 5,
	PANEL_SHARE = 0.35;
const TAB_ROWS = 1,
	BREADCRUMB_ROWS = 1,
	EDITOR_HEADER_ROWS = TAB_ROWS + BREADCRUMB_ROWS,
	STATUS_ROWS = 1;
const MIN_COLUMNS = 30,
	MIN_ROWS = 8;
const NOTIFICATION_MS = 10_000;
/** Navigation does not hold up keys for longer, so that a hung disk does not block the program. */
const NAVIGATION_WAIT_MS = 1_000;
/** How many recently opened files quick open remembers, as in VS Code. */
const MAX_RECENT_FILES = 200;
/** After this time the server certainly watches a file that was just opened. */
const WATCH_START_MS = 1_000;
const MAX_NOTIFICATION_WIDTH = 60,
	MAX_DIALOG_WIDTH = 64;

type Part = 'editor' | 'panel' | 'sideBar';
/** A tab with a file or with a view that has no file. */
type Tab = TextDocument | DiffEditor | KeybindingsEditor;
type SideBarView = 'explorer' | 'search' | 'scm';
const ACTIVITY_ICONS: Record<SideBarView, string> = { explorer: '≡', search: '⌕', scm: '⎇' };
interface OpenDialog extends views.DialogState {
	focusedButton: number;
	readonly answer: (button: string | undefined) => void;
}

/** Something that covers the window: a selection list, a menu or a question. */
interface Overlay {
	readonly origin: Point;
	readonly width: number;
	readonly height: number;
	/** A click outside. Returns `true` when the click also concerns what is underneath. */
	readonly dismiss: (event: MouseEvent) => boolean;
	readonly scroll?: (lines: number) => void;
}

/** How many lines one step of the wheel scrolls. */
const WHEEL_LINES = 3;

const APPLICATION_NAME = 'term-code';

const AUTO_SAVE = 'files.autoSave',
	CONFIRM_DROP = 'explorer.confirmDragAndDrop';

/** The location of the user's settings files. */
export interface UserFiles {
	readonly settings: string;
	readonly keybindings: string;
}

const isInside = ({ origin, width, height }: Overlay, { x, y }: Point): boolean =>
	x >= origin.x && x < origin.x + width && y >= origin.y && y < origin.y + height;
const isDocument = (tab: Tab): tab is TextDocument => tab instanceof TextDocument;
const isTab = (value: unknown): value is Tab =>
	value instanceof TextDocument || value instanceof DiffEditor || value instanceof KeybindingsEditor;
/** The file that can be changed on this tab. In a comparison it is on the right side, if that is the version from disk. */
const documentOf = (tab: Tab | undefined): TextDocument | undefined =>
	tab instanceof DiffEditor ? tab.document : tab && isDocument(tab) ? tab : undefined;
/** The editor on the tab. In a comparison, the one that receives the keys. */
const editorOf = (tab: Tab | undefined): TerminalCodeEditor | undefined =>
	tab instanceof DiffEditor ? tab.activeEditor : tab && isDocument(tab) ? tab.editor : undefined;
/** The file of the tab, if it is already on disk. */
const fileOf = (tab: Tab | undefined): URI | undefined =>
	tab instanceof DiffEditor ? tab.resource : tab && isDocument(tab) && !tab.isUntitled ? tab.uri : undefined;
const parentOf = (uri: URI): URI => URI.joinPath(uri, '..');
const isEditorAction = (id: string): boolean => Array.from(EditorExtensionsRegistry.getEditorActions()).some(action => action.id === id);

/** The program window: layout, focus, open files and commands. */
export class Workbench extends Disposable {
	readonly search: SearchView;
	readonly git: GitRepository;
	readonly gitActions: GitActions;
	readonly branches: BranchActions;
	readonly commits: CommitActions;
	readonly remotes: RemoteActions;
	readonly scm: SourceControlView;
	readonly timeline: TimelineView;
	readonly panel: TerminalPanel;
	readonly fileOperations: FileOperations;
	readonly menuBar: MenuBar;

	private readonly settings: Settings;
	private readonly autoSave: AutoSave;
	private readonly services: EditorServices;
	private readonly keybindings: Keybindings;
	private readonly userKeybindings: UserKeybindings;
	private readonly keybindingsEditing: KeybindingsEditingService;
	private readonly quickInput: QuickInput;
	private readonly fileDialogs: FileDialogs;
	/** The part of the command service used by the palette and menus. */
	private readonly commands = {
		executeCommand: (id: string, ...args: unknown[]) => this.executeCommand(id, ...args),
	} as unknown as ICommandService;
	private readonly openedFolder = this._register(new MutableDisposable<Explorer>());
	private languages!: Languages;
	private readonly tabs: Tab[] = [];
	/** Open files: from their own tabs and from comparisons. The same file may be in several places at once. */
	private readonly documents: TextDocument[] = [];
	private readonly didOpenDocument = this._register(new Emitter<TextDocument>());
	private readonly opening = new Map<string, Promise<TextDocument | undefined>>();
	private readonly fileWatchers = new Map<TextDocument, IDisposable>();
	/** Most recently used first; closing a tab goes back to the previous one, as in VS Code. */
	private history: Tab[] = [];
	/** Most recently used first, including closed ones. */
	private recentFiles: URI[] = [];
	private focusedPart: Part = 'editor';
	private isSideBarVisible = false;
	private isPanelVisible = false;
	private isPanelMaximized = false;
	private sideBarView: SideBarView = 'explorer';
	/** In the Explorer, the file history has the focus, not the tree. */
	private isInTimeline = false;
	private readonly activityHover = new ActivityHover<SideBarView>(view => this.peekSideBar(view));
	/** Only pointing at an icon opened the bar, so clicking the icon should go to the bar, not hide it. */
	private isSideBarPeeked = false;
	private dialog: OpenDialog | undefined;
	/** Questions that wait for the answer to the current one. Background operations ask them, e.g. pulling commits. */
	private readonly waitingDialogs: OpenDialog[] = [];
	/** What is on top in the drawn frame. */
	private overlay: Overlay | undefined;
	private readonly mouse = new MouseDispatcher(
		point => this.targetAt(point),
		() => this.requestRender(),
	);
	/** The mouse button was last pressed here. */
	private mousePosition: Point = { x: 0, y: 0 };
	private notifications: { readonly severity: views.Severity; readonly message: string }[] = [];
	private notificationTimer: NodeJS.Timeout | undefined;
	private statusMessage = '';
	private clipboard = '';
	private scheduledRender: NodeJS.Immediate | undefined;
	private readonly inputQueue: InputEvent[] = [];
	/** The rest of an event that is already in the log. */
	private requeuedInput: InputEvent | undefined;
	private navigation: Promise<unknown> | undefined;
	/** Selecting the open file in the Explorer. */
	private revealing: Promise<unknown> | undefined;
	private isWaiting = false;

	private constructor(
		private readonly terminal: Terminal,
		private readonly connection: ServerConnection,
		private readonly theme: Theme,
		userFiles: UserFiles,
		private readonly log: ActionLog,
		private readonly exit: () => void,
	) {
		super();
		this.settings = this._register(
			new Settings(serverUri(userFiles.settings), {
				files: connection.files,
				hasUnsavedChanges: resource => this.findDocument(resource)?.isDirty ?? false,
				navigate: change => this.navigate(change),
				reportError: message => this.fail(message),
			}),
		);
		this.services = createEditorServices(theme, this.settings, {
			activeEditor: () => this.activeEditor,
			focusedInput: () => this.focusedInput,
			focusEditor: () => this.setFocus('editor'),
			quickInput: () => this.quickInput.service,
			notify: message => this.notify('info', message),
			showStatus: message => this.showStatus(message),
			showContextMenu: menu => this.openContextMenu(menu),
		});
		registerWorkbenchCommands(this);
		this.keybindings = this._register(new Keybindings(this.services.contextKeys));
		this._register(this.keybindings.onDidChange(() => this.requestRender()));
		this.userKeybindings = this._register(
			new UserKeybindings(serverUri(userFiles.keybindings), connection.files, message => this.notify('error', message)),
		);
		this._register(this.userKeybindings.onDidChange(items => this.keybindings.setUserKeybindings(items)));
		this.keybindingsEditing = this._register(this.createKeybindingsEditing());
		this.quickInput = this._register(new QuickInput(this.services));
		this._register(this.quickInput.onDidChange(() => this.requestRender()));
		this._register(this.quickInput.onDidClickItem(item => this.run(this.navigate(this.quickInput.acceptItem(item)))));
		this.fileDialogs = this.createFileDialogs();
		this.fileOperations = this.createFileOperations();
		this.menuBar = new MenuBar({
			contextKeys: this.services.contextKeys,
			keybindings: this.keybindings.service,
			commands: this.commands,
			keyLabel: command => this.keybindings.label(command),
			run: (command, context) => this.run(this.executeMenuCommand(command, context)),
		});
		this._register(this.registerQuickAccess());
		this.search = this._register(this.createSearch());
		this._register(this.search.onDidChange(() => this.requestRender()));
		this.git = this._register(new GitRepository(connection));
		this.gitActions = this.createGitActions();
		this.branches = new BranchActions(this.git, this.gitHost);
		this.commits = new CommitActions(this.git, {
			...this.gitHost,
			restoreMessage: message => this.scm.restoreMessage(message),
			showComparison: async range => {
				this.showSourceControl();
				this.scm.focusHistory();
				await this.navigate(this.scm.history.showComparison(range));
			},
		});
		this.remotes = new RemoteActions(this.git, this.settings, this.gitHost);
		this._register(new CredentialPrompts(connection, this.quickInput.service));
		this.scm = this._register(this.createSourceControl());
		this._register(this.scm.onDidChange(() => this.requestRender()));
		this._register(this.git.onDidChangeVersion(() => this.reloadDiffs()));
		this.timeline = this._register(this.createTimeline());
		this._register(this.timeline.onDidChange(() => this.requestRender()));
		this.panel = this._register(
			new TerminalPanel(theme, connection, {
				folder: () => this.explorer?.root.uri.path,
				scrollback: () => this.settings.read('terminal.integrated.scrollback'),
				reportError: message => this.fail(message),
				closed: () => this.hidePanel(),
				focus: () => this.setFocus('panel'),
				showMenu: menu => this.openContextMenu(menu),
			}),
		);
		this._register(this.panel.onDidChange(() => this.requestRender()));
		this.autoSave = this._register(
			new AutoSave(this.settings, {
				documents: () => this.documents,
				save: document => this.saveAutomatically(document),
			}),
		);
		this.applySettings();
		terminal.onInput = events => {
			const isHover = (event: InputEvent): boolean => event.type === 'hover';
			events.filter(isHover).forEach(event => this.handleHover(event as HoverEvent));
			// Mouse movement alone usually changes nothing, so it does not redraw the screen.
			if (!events.every(isHover)) {
				this.inputQueue.push(...events.filter(event => !isHover(event)));
				void this.drainInput();
			}
		};
		terminal.onResize = () => this.render();
		this._register(
			connection.files.onDidFilesChange(event => {
				this.refreshDocuments(event);
				this.forgetDeletedFiles(event);
				this.git.filesChanged(event);
			}),
		);
		this._register(
			toDisposable(() => {
				clearImmediate(this.scheduledRender);
				clearTimeout(this.notificationTimer);
				this.mouse.cancel();
				this.activityHover.reset();
			}),
		);
	}

	static async create(
		terminal: Terminal,
		connection: ServerConnection,
		userFiles: UserFiles,
		log: ILogService,
		exit: () => void,
	): Promise<Workbench> {
		const theme = await Theme.load();
		registerThemeSetting(
			theme.entries.map(({ id }) => id),
			DEFAULT_THEME,
		);
		const workbench = new Workbench(terminal, connection, theme, userFiles, new ActionLog(log), exit);
		const { languages, languageConfigurations } = workbench.services;
		workbench.languages = workbench._register(
			await Languages.register(languages, languageConfigurations, theme, message => workbench.notify('error', message)),
		);
		await Promise.all([workbench.userKeybindings.load(), workbench.settings.load()]);
		// The first frame should already have the right colors.
		await theme.use(workbench.settings.read(COLOR_THEME));
		return workbench;
	}

	/** A change in the settings file takes effect right away. Indentation, editor options and auto save track it themselves. */
	private applySettings(): void {
		const { settings, theme } = this;
		this._register(theme.onDidChange(() => this.requestRender()));
		this._register(
			settings.onDidChangeConfiguration(event => {
				// The names alone, because a value may be private, e.g. a path.
				this.log.event('settings changed', { keys: [...event.affectedKeys] });
				if (event.affectsConfiguration(COLOR_THEME)) {
					this.run(theme.use(settings.read(COLOR_THEME)));
				}
				if (event.affectsConfiguration('files.exclude')) {
					this.run(this.explorer?.setExcludes(this.explorerExcludes) ?? Promise.resolve());
				}
				if (event.affectsConfiguration('terminal.integrated.scrollback')) {
					this.panel.updateScrollback();
				}
				this.requestRender();
			}),
		);
		const detectLanguages = (): void => this.documents.forEach(document => this.run(document.detectLanguage(this.languages)));
		this._register(applyFileAssociations(settings, detectLanguages));
	}

	private get explorerExcludes(): ExplorerExcludes {
		const { files } = this.connection,
			ignoreCase = !files.hasCapability(serverUri('/'), FileSystemProviderCapabilities.PathCaseSensitive);
		return parseExcludeExpression({ ...this.settings.read('files.exclude') }, { ignoreCase });
	}

	/** The tree of the open folder. */
	get explorer(): Explorer | undefined {
		return this.openedFolder.value;
	}
	private get activeTab(): Tab | undefined {
		return this.history[0];
	}
	/** The file on the active tab, also in a comparison. */
	get active(): TextDocument | undefined {
		return documentOf(this.activeTab);
	}
	private get activeEditor(): TerminalCodeEditor | undefined {
		return editorOf(this.activeTab);
	}
	/** The comparison on the active tab. */
	get diffEditor(): DiffEditor | undefined {
		return this.activeTab instanceof DiffEditor ? this.activeTab : undefined;
	}
	/** The shortcuts editor on the active tab. */
	get keybindingsEditor(): KeybindingsEditor | undefined {
		return this.activeTab instanceof KeybindingsEditor ? this.activeTab : undefined;
	}
	/** The tab that a command concerns: the one on which the menu was opened, and without a menu the active one. */
	tabFor(context: unknown): Tab | undefined {
		// The tab may have disappeared while the menu was open. The command must not then hit another one.
		return isTab(context) ? this.tabs.find(tab => tab === context) : this.activeTab;
	}
	documentFor(context: unknown): TextDocument | undefined {
		return documentOf(this.tabFor(context));
	}
	/** The file or folder that a command concerns: from the tab menu, selected in the Explorer or from the active tab. */
	resourceFor(context: unknown): URI | undefined {
		return this.hasExplorerFocus && !isTab(context) ? this.explorer?.focused?.uri : fileOf(this.tabFor(context));
	}
	get activeFile(): URI | undefined {
		return fileOf(this.activeTab);
	}
	/** The editor from the most recently used tab that has one. */
	private get lastEditor(): TerminalCodeEditor | undefined {
		return editorOf(this.history.find(tab => editorOf(tab)));
	}
	/** The list with the focus: keyboard shortcuts or what is on the side bar. */
	get list(): ListView | undefined {
		if (this.hasEditorFocus) {
			return this.keybindingsEditor;
		}
		return this.sideBarList;
	}
	private get sideBarList(): ListView | undefined {
		return { explorer: this.isTimelineActive ? this.timeline : this.explorer, search: this.search, scm: this.scm }[this.sideBarView];
	}
	/** Something covers the window and takes over the keys. */
	private get isCovered(): boolean {
		return this.dialog !== undefined || this.quickInput.isVisible || this.menuBar.isOpen;
	}
	/** Keys go to the editor or its find window. */
	private get hasEditorFocus(): boolean {
		return this.focusedPart === 'editor' && !this.isCovered;
	}
	private get hasSideBarFocus(): boolean {
		return this.focusedPart === 'sideBar' && !this.isCovered;
	}
	private get hasPanelFocus(): boolean {
		return this.focusedPart === 'panel' && !this.isCovered;
	}
	private get hasSearchFocus(): boolean {
		return this.hasSideBarFocus && this.sideBarView === 'search';
	}
	/** The focus is on the list of changes or in the commit message field. */
	get hasSourceControlFocus(): boolean {
		return this.hasSideBarFocus && this.sideBarView === 'scm';
	}
	private get hasExplorerFocus(): boolean {
		return this.hasSideBarFocus && this.sideBarView === 'explorer' && this.explorer !== undefined && !this.isTimelineActive;
	}
	private get isTimelineActive(): boolean {
		return this.isInTimeline && this.timeline.isAvailable;
	}
	/** The focus is in the file history below the tree. */
	private get hasTimelineFocus(): boolean {
		return this.hasSideBarFocus && this.sideBarView === 'explorer' && this.isTimelineActive;
	}
	/** The editor or text field that receives typing. */
	private get focusedInput(): TerminalCodeEditor | undefined {
		if (this.dialog || this.menuBar.isOpen) {
			return undefined;
		}
		return this.quickInput.focusedInput ?? (this.focusedPart === 'sideBar' ? this.focusedSideBarInput : this.focusedEditorInput);
	}
	private get focusedSideBarInput(): TerminalCodeEditor | undefined {
		return this.sideBarView === 'explorer' ? this.explorer?.edit?.input.editor : this[this.sideBarView].focusedInput;
	}
	private get focusedEditorInput(): TerminalCodeEditor | undefined {
		return this.focusedPart === 'editor' ? (this.activeEditor ?? this.keybindingsEditor)?.focusedInput : undefined;
	}
	private get bodyRows(): number {
		return this.terminal.rows - TITLE_BAR_ROWS - STATUS_ROWS;
	}

	/** Opens the folder or file given at startup. */
	open(path: string): Promise<void> {
		return this.navigate(this.openInitial(path));
	}

	private async openInitial(path: string): Promise<void> {
		const uri = serverUri(path),
			stat = await this.connection.files.stat(uri).catch(() => undefined);
		if (stat?.isDirectory) {
			await this.changeFolder(uri);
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

	/** Keeps unsaved changes when the program ends without the user's consent, e.g. after the SSH connection dropped. */
	async preserveUnsaved(): Promise<void> {
		const saves = this.documents
			.filter(document => document.isDirty)
			.map(document => {
				const { path } = document.isUntitled ? URI.joinPath(this.newFileFolder ?? serverUri('/'), document.name) : document.uri;
				return this.connection.recovery('preserve', { file: path, content: document.text });
			});
		await Promise.race([Promise.allSettled(saves), new Promise(resolve => setTimeout(resolve, PRESERVE_TIMEOUT_MS))]);
	}

	serverStopped(): void {
		this.notify('error', 'The term-code server has stopped. Copy your unsaved changes and restart term-code.');
	}

	//#region Commands
	async save(document: TextDocument | undefined): Promise<boolean> {
		if (!document) {
			return true;
		}
		if (document.isUntitled) {
			this.activate(document, true);
			return this.saveAs(document);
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

	/** Asks nothing, because a window with a question would interrupt typing. */
	private async saveAutomatically(document: TextDocument): Promise<void> {
		try {
			await document.save({ isAutomatic: true });
		} catch (error) {
			const reason = error instanceof SaveConflictError ? 'The content of the file is newer.' : `${error.message}.`;
			this.fail(`Failed to save '${document.name}' automatically: ${reason} Save it yourself to continue.`);
		}
	}

	toggleAutoSave(): Promise<void> {
		const next: AutoSaveMode = this.settings.read(AUTO_SAVE) === 'off' ? 'afterDelay' : 'off';
		return this.settings.updateValue(AUTO_SAVE, next);
	}

	async saveAll(): Promise<void> {
		for (const document of this.documents.filter(candidate => candidate.isDirty)) {
			await this.save(document);
		}
	}

	/** Saves under the chosen name. The tab then shows the new file, and the previous one stays unchanged. */
	async saveAs(document: TextDocument | undefined): Promise<boolean> {
		const saved = document && (await this.writeAs(document));
		if (!saved) {
			return false;
		}
		const opened = this.findDocument(saved.target);
		if (!opened) {
			await this.navigate(this.replaceDocument(document, saved.target, saved.written));
		} else if (opened !== document) {
			this.removeTabsOf(document);
			this.activate(opened, true);
		}
		return true;
	}

	/** Asks for a place and saves the content there. There is no result when the user canceled or saving failed. */
	private async writeAs(document: TextDocument): Promise<{ readonly target: URI; readonly written: WrittenCopy | undefined } | undefined> {
		const suggested = async (): Promise<URI> =>
			document.isUntitled ? URI.joinPath(this.newFileFolder ?? (await this.userHome()), document.name) : document.uri;
		const target = await this.pickIn(async () => this.fileDialogs.saveAs(await suggested()));
		if (!target) {
			return undefined;
		}
		const write = async (): Promise<WrittenCopy | undefined> => {
			const opened = this.findDocument(target);
			if (opened === document) {
				await document.save({ overwrite: true });
				return undefined;
			}
			const written = await document.writeTo(target);
			// A file open on another tab should show the new content.
			await opened?.revert();
			return written;
		};
		try {
			return { target, written: await this.navigate(write()) };
		} catch (error) {
			this.fail(`Failed to save '${nameOf(target)}': ${error.message}`);
			return undefined;
		}
	}

	async revert(document = this.active): Promise<void> {
		if (!document?.isUntitled) {
			await document?.revert().catch(error => this.fail(error.message));
		}
	}

	newUntitledFile(): void {
		const names = new Set(this.documents.filter(({ isUntitled }) => isUntitled).map(({ name }) => name));
		let number = 1;
		while (names.has(`Untitled-${number}`)) {
			number++;
		}
		const document = TextDocument.createUntitled(`Untitled-${number}`, this.connection.files, this.services);
		this.addDocument(document);
		this.addTab(document);
		this.activate(document, true);
	}

	async closeEditor(tab: Tab | undefined): Promise<boolean> {
		if (!tab) {
			return true;
		}
		const document = documentOf(tab);
		// As in VS Code, there is nothing to ask about when the changes are just being saved.
		if (document?.isSaving) {
			// Without an answer, e.g. after the server is killed, the question below lets the user close the file anyway.
			const saved = document.whenSaved().then(() => true),
				isFinished = await this.navigate(raceTimeout(saved, NAVIGATION_WAIT_MS));
			if (isFinished && document.hasSaveFailed) {
				// The user already sees the reason, or a question about the newer content on disk.
				return false;
			}
			if (!this.tabs.includes(tab)) {
				return true;
			}
		}
		// A file that is also open on another tab stays in the program together with its changes, so there is nothing to ask about.
		if (document?.isDirty && this.tabsOf(document).length === 1) {
			// The question itself would take the focus from the file, so it would be saved anyway.
			const isSavedOnLeaving = !document.isUntitled && !document.hasSaveFailed && this.autoSave.modeFor(document) === 'onFocusChange';
			const answer = isSavedOnLeaving
				? 'Save'
				: await this.ask(
						`Do you want to save the changes you made to ${document.name}?`,
						"Your changes will be lost if you don't save them.",
						['Save', "Don't Save", 'Cancel'],
					);
			if (answer === 'Save' ? !(await this.saveBeforeClosing(document)) : answer !== "Don't Save") {
				return false;
			}
		}
		this.removeTab(tab);
		return true;
	}

	async closeOtherEditors(tab: Tab | undefined): Promise<void> {
		if (tab) {
			await this.closeEditors(this.tabs.filter(other => other !== tab));
		}
	}
	async closeEditorsToTheRight(tab: Tab | undefined): Promise<void> {
		if (tab) {
			await this.closeEditors(this.tabs.slice(this.tabs.indexOf(tab) + 1));
		}
	}
	async closeSavedEditors(): Promise<void> {
		await this.closeEditors(this.tabs.filter(tab => !tab.isDirty));
	}
	async closeAllEditors(): Promise<void> {
		await this.closeEditors([...this.tabs]);
	}
	/** First asks about unsaved files. Canceling at any of them leaves the remaining tabs. */
	private async closeEditors(tabs: readonly Tab[]): Promise<void> {
		if (!(await this.closeUnsavedEditors(tabs))) {
			return;
		}
		// The active one last. Otherwise after every close the next one would become active and change the order of recent files.
		for (const tab of tabs.toSorted((a, b) => Number(a === this.activeTab) - Number(b === this.activeTab))) {
			if (this.tabs.includes(tab)) {
				this.removeTab(tab);
			}
		}
	}

	private async saveBeforeClosing(document: TextDocument): Promise<boolean> {
		return document.isUntitled ? (await this.writeAs(document)) !== undefined : this.save(document);
	}

	/** Closes a tab without asking about unsaved changes. */
	private removeTab(tab: Tab): void {
		const editor = editorOf(tab),
			document = documentOf(tab);
		this.tabs.splice(this.tabs.indexOf(tab), 1);
		this.history = this.history.filter(candidate => candidate !== tab);
		if (editor) {
			carryFind(editor, this.lastEditor);
		}
		if (this.active) {
			this.rememberFile(this.active.uri);
		}
		if (tab !== document) {
			tab.dispose();
		}
		if (document) {
			this.releaseDocument(document);
		}
		this.setFocus(!this.tabs.length && this.isSideBarVisible ? 'sideBar' : this.focusedPart);
	}

	/** The tabs on which this file is visible: its own and comparisons. */
	private tabsOf(document: TextDocument): Tab[] {
		return this.tabs.filter(tab => documentOf(tab) === document);
	}
	private removeTabsOf(document: TextDocument): void {
		for (const tab of this.tabsOf(document)) {
			this.removeTab(tab);
		}
	}
	/** Closes a file that is no longer visible on any tab. */
	private releaseDocument(document: TextDocument): void {
		if (!this.tabsOf(document).length && this.documents.includes(document)) {
			this.log.event('file closed', { file: document.uri.path, isDirty: document.isDirty });
			this.documents.splice(this.documents.indexOf(document), 1);
			this.stopWatching(document);
			document.dispose();
		}
	}

	switchEditor(delta: number): void {
		const count = this.tabs.length;
		if (count) {
			this.activate(this.tabs[(this.tabs.indexOf(this.activeTab!) + delta + count) % count]!, true);
		}
	}

	/** Moves the active tab. At the end of the bar it does nothing, as in VS Code. */
	moveEditor(delta: 1 | -1): void {
		const index = this.tabs.indexOf(this.activeTab!) + delta;
		if (this.activeTab && index >= 0 && index < this.tabs.length) {
			this.moveTab(this.activeTab, index);
		}
	}
	private moveTab(tab: Tab, index: number): void {
		const from = this.tabs.indexOf(tab);
		// Renaming a file during a drag replaces the tab with another one.
		if (from >= 0) {
			this.tabs.splice(from, 1);
			this.tabs.splice(index, 0, tab);
			this.requestRender();
		}
	}

	openEditorAt(index: number): void {
		if (this.tabs[index]) {
			this.activate(this.tabs[index], true);
		}
	}

	toggleSideBar(): void {
		if (this.isSideBarVisible) {
			this.hideSideBar();
		} else {
			this.focusSideBar();
		}
	}
	private hideSideBar(): void {
		this.isSideBarVisible = false;
		this.isSideBarPeeked = false;
		this.search.setVisible(false);
		this.activityHover.reset();
		this.setFocus('editor');
	}

	focusSideBar(): void {
		if (this.canShow(this.sideBarView)) {
			this.showSideBar(this.sideBarView);
		}
	}
	/** Selects the file in the Explorer and moves the focus there. */
	async revealInExplorer(resource: URI | undefined): Promise<void> {
		if (!resource) {
			return;
		}
		if (await this.explorer?.reveal(resource)) {
			this.showSideBar('explorer');
		} else {
			// E.g. a file from outside the open folder or from `.git`, which the tree does not show.
			this.fail(`The explorer does not show '${nameOf(resource)}'.`);
		}
	}
	/** As in VS Code, from the Explorer the same shortcut goes back to the editor. */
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
	showSourceControl(): void {
		this.showSideBar('scm');
	}
	private showSideBar(view: SideBarView): void {
		this.isInTimeline = false;
		this.revealSideBar(view);
		this.setFocus('sideBar');
	}
	/** Shows a view, and the focus stays where it was. */
	private revealSideBar(view: SideBarView): void {
		if (view !== 'explorer') {
			this.fileOperations.cancelEdit();
		}
		this.sideBarView = view;
		this.isSideBarVisible = true;
		this.search.setVisible(view === 'search');
		this.requestRender();
	}
	/** The icon of a view was pointed at. Does not take the focus, because the user may have been typing at that time. */
	private peekSideBar(view: SideBarView): void {
		if (!this.isSideBarVisible && !this.isCovered && this.canShow(view)) {
			this.revealSideBar(view);
			this.isSideBarPeeked = true;
		}
	}
	/** Without an open folder there is no file tree. */
	private canShow(view: SideBarView): boolean {
		return view !== 'explorer' || this.explorer !== undefined;
	}
	focusEditor(): void {
		if (this.activeEditor) {
			this.activeEditor.focus();
		} else {
			this.setFocus('editor');
		}
	}
	/** Goes around the visible parts of the window in the order from VS Code. When only the editor is visible, shows the side bar. */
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
	/** The space bar: shows an item, and the focus stays on the list. In the shortcuts editor it shows the list of actions. */
	async previewInList(): Promise<void> {
		if (this.hasEditorFocus) {
			await this.keybindingsEditor?.showActions();
			return;
		}
		if (this.hasTimelineFocus) {
			await this.navigate(this.timeline.openFocused(false));
			return;
		}
		await (this.sideBarView === 'explorer' ? this.openFocused(false) : this.navigate(this[this.sideBarView].toggleOrPreviewFocused()));
	}

	async openFocused(moveFocus: boolean): Promise<void> {
		const item = this.explorer?.focused;
		if (!item?.parent) {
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
		if (await this.finishEditing()) {
			this.exit();
		}
	}

	/** Before closing a folder or the program: saves what is saved automatically, and asks about the rest. */
	private async finishEditing(): Promise<boolean> {
		const isAutomatic = (document: TextDocument): boolean =>
			document.isDirty && !document.isUntitled && !document.hasSaveFailed && this.autoSave.modeFor(document) !== 'off';
		await Promise.all(this.documents.filter(isAutomatic).map(document => this.saveAutomatically(document)));
		return this.closeUnsavedEditors(this.tabs);
	}

	/** Asks about unsaved files one by one. Returns `false` when the user canceled. */
	private async closeUnsavedEditors(tabs: readonly Tab[]): Promise<boolean> {
		for (const tab of tabs.filter(candidate => candidate.isDirty)) {
			this.activate(tab, true);
			if (!(await this.closeEditor(tab))) {
				return false;
			}
		}
		return true;
	}

	/** Opens the menu with the given name from the bar, and without a name the first one. */
	openMenu(name?: unknown): void {
		this.quickInput.cancel(QuickInputHideReason.Blur);
		this.updateContextKeys();
		this.menuBar.openBarMenu(BAR_MENUS.find(candidate => candidate.name === name));
		this.requestRender();
	}
	/**
	 * A menu at the place of the click or at the given one. Its items concern what has the focus now, or the given tab. The menu remembers
	 * a commit from the history itself, because the list may refresh underneath it.
	 */
	private openContextMenu(menu: MenuId, { tab, origin = this.mousePosition }: { tab?: Tab; origin?: Point } = {}): void {
		this.updateContextKeys();
		if (tab) {
			this.updateTabContextKeys(tab);
		}
		this.menuBar.open(menu, origin, tab ?? this.commitUnder(menu));
		this.requestRender();
	}

	private commitUnder(menu: MenuId): CommitRow | TimelineCommit | undefined {
		return menu === MenuId.SCMHistoryItemContext
			? this.scm.history.focusedCommit
			: menu === MenuId.TimelineItemContext
				? this.timeline.focusedCommit
				: undefined;
	}

	//#region Folder and file pickers
	/** A folder replaces the current one, and a file opens on a tab. */
	async openFileOrFolderDialog(): Promise<void> {
		const picked = await this.pickIn(async () => this.fileDialogs.openFileOrFolder(await this.dialogFolder()));
		if (!picked) {
			return;
		}
		const { isDirectory } = await this.navigate(this.connection.files.stat(picked));
		if (isDirectory) {
			await this.openFolder(picked);
		} else {
			await this.navigate(this.openFile(picked));
		}
	}

	async openFolderDialog(): Promise<void> {
		const folder = await this.pickIn(async () => this.fileDialogs.openFolder(await this.dialogFolder()));
		if (folder) {
			await this.openFolder(folder);
		}
	}

	/**
	 * The window starts next to the open folder, because other repositories usually are there. `Ctrl+P` opens files from this folder
	 * faster.
	 */
	private async dialogFolder(): Promise<URI> {
		return this.explorer ? parentOf(this.explorer.root.uri) : (this.newFileFolder ?? (await this.userHome()));
	}

	/** Opens another folder in place of the current one. Terminals keep running, so as not to stop the programs running in them. */
	private async openFolder(folder: URI): Promise<void> {
		if (folder.path === this.explorer?.root.uri.path) {
			this.showSideBar('explorer');
		} else if (await this.finishEditing()) {
			await this.navigate(this.changeFolder(folder));
		}
	}

	async closeFolder(): Promise<void> {
		if (this.explorer && (await this.finishEditing())) {
			await this.navigate(this.changeFolder(undefined));
		}
	}

	/** Tabs, search results and recent files concern the previous folder, so they disappear with it, as in VS Code. */
	private async changeFolder(folder: URI | undefined): Promise<void> {
		for (const tab of [...this.tabs]) {
			this.removeTab(tab);
		}
		this.log.event(folder ? 'folder opened' : 'folder closed', { folder: (folder ?? this.explorer?.root.uri)?.path });
		this.recentFiles = [];
		// Before the tree is loaded, because the project may hide some files.
		await this.settings.setFolder(folder);
		const explorer = folder && new Explorer(folder, this.connection.files, this.explorerExcludes, error => this.reportError(error));
		this.openedFolder.value = explorer;
		this.git.setFolder(folder);
		this.timeline.setFile(undefined);
		this.search.clear();
		if (explorer) {
			explorer.onDidChange(() => this.requestRender());
			this.showSideBar('explorer');
			await explorer.expand(explorer.root);
		} else {
			this.hideSideBar();
		}
	}

	/** Starts an operation that will show a selection list, and holds up keys until the list is ready for typing. */
	pickIn<T>(open: () => Promise<T>): Promise<T> {
		const isReady = this.quickInput.whenNextReady(),
			result = open();
		void this.navigate(Promise.race([isReady, result])).catch(() => undefined);
		return result;
	}

	/** New files go here: next to the most recently used one if it is in the open folder, and otherwise to the folder itself. */
	private get newFileFolder(): URI | undefined {
		const root = this.explorer?.root.uri,
			last = this.history.find((tab): tab is TextDocument => isDocument(tab) && !tab.isUntitled)?.uri;
		return last && (!root || isInFolder(last, root)) ? parentOf(last) : root;
	}

	private async userHome(): Promise<URI> {
		return serverUri(await this.connection.environment('userHome', undefined));
	}

	private createFileDialogs(): FileDialogs {
		return new FileDialogs(this.services, {
			files: this.connection.files,
			quickInput: this.quickInput.service,
			userHome: () => this.userHome(),
			notify: message => this.notify('info', message),
		});
	}

	private createFileOperations(): FileOperations {
		return new FileOperations(this.services, {
			files: this.connection.files,
			explorer: () => this.explorer,
			hasExplorerFocus: () => this.hasExplorerFocus,
			focusExplorer: () => this.showSideBar('explorer'),
			activeFile: () => this.activeFile,
			documentsIn: resource => this.documentsIn(resource),
			openFile: file => this.openFile(file),
			openUntitled: () => this.newUntitledFile(),
			didMove: (source, target) => this.moveDocuments(source, target),
			didDelete: resource => {
				for (const document of this.documentsIn(resource)) {
					this.removeTabsOf(document);
				}
			},
			navigate: change => this.navigate(change),
			confirmsDrop: () => this.settings.read(CONFIRM_DROP),
			stopConfirmingDrop: () => this.settings.updateValue(CONFIRM_DROP, false),
			ask: (message, detail, buttons) => this.ask(message, detail, buttons),
			showStatus: message => this.showStatus(message),
			reportError: message => this.fail(message),
		});
	}
	//#endregion

	//#region The terminal panel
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
	/** A terminal without the focus first gets it, so the same shortcut opens the terminal, returns to it and hides it. */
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
	createTerminal(folder?: string): void {
		this.isPanelVisible = true;
		this.layoutPanel();
		this.panel.create(folder);
		this.setFocus('panel');
	}
	/** A new terminal in the folder selected in the Explorer or in the one that contains the file. */
	openInTerminal(): void {
		const item = this.hasExplorerFocus ? this.explorer?.focused : undefined,
			file = this.activeFile;
		this.createTerminal((item ? folderOf(item).uri : file && parentOf(file))?.path);
	}
	/** Pastes text copied in the program. */
	pasteIntoTerminal(): void {
		this.showPanel();
		this.panel.paste(this.clipboard);
	}
	copyTerminalSelection(): void {
		this.copyText(this.panel.selectedText);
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
	/** The first line of the panel; when the panel is hidden, the line below the editor. */
	private get panelY(): number {
		return TITLE_BAR_ROWS + this.bodyRows - this.panelRows;
	}
	private layoutPanel(): void {
		this.panel.layout(this.terminal.columns - this.editorX, this.panelRows);
	}
	//#endregion

	//#region Project search
	/** The search text starts with the selection in the editor, as in VS Code. */
	findInFiles(showReplace: boolean): void {
		const editor = this.activeEditor?.asCodeEditor;
		this.search.start({ text: (editor && getSelectionSearchString(editor, 'single', true)) ?? undefined, showReplace });
		this.showSearch();
	}
	findInFolder(): void {
		const { explorer } = this,
			item = explorer?.focused;
		if (explorer && item) {
			const folder = folderOf(item).uri;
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
		return new SearchView(this.services, this._register(new TextSearch(host, this.connection, this.settings)), {
			...host,
			files: this.connection.files,
			onDidOpenDocument: this.didOpenDocument.event,
			open: (uri, range, moveFocus) => this.openListedFile(uri, range, moveFocus),
			// An untitled file stays unsaved, because a question about its place would interrupt replacing in the project.
			save: async document => document.isUntitled || this.save(document),
			ask: (message, detail, buttons) => this.ask(message, detail, buttons),
			reportError: message => this.fail(message),
			focus: () => this.setFocus('sideBar'),
			showMenu: () => this.openContextMenu(MenuId.SearchContext),
			navigate: action => this.navigate(action),
		});
	}
	//#endregion

	//#region Git
	private createGitActions(): GitActions {
		return new GitActions(this.git, {
			files: this.connection.files,
			documents: () => this.documents,
			save: document => this.save(document),
			openFile: (uri, moveFocus) => this.openListedFile(uri, undefined, moveFocus),
			openDocument: async uri => {
				const opened = this.findDocument(uri);
				if (opened) {
					// Git may already list a change that the editor has not loaded yet, and the comparison would not show it.
					await this.refreshDocument(opened);
				}
				return this.getDocument(uri);
			},
			showDiff: (key, moveFocus) => {
				const tab = this.tabs.find(candidate => candidate instanceof DiffEditor && candidate.key === key);
				if (tab) {
					this.activate(tab, moveFocus);
				}
				return tab !== undefined;
			},
			openDiff: (source, moveFocus) => this.openDiff(source, moveFocus),
			navigate: change => this.navigate(change),
			ask: question => this.askInGit(question),
			createBranch: () => this.pickIn(() => this.branches.createForCommit()),
			notify: message => this.notify('info', message),
			showStatus: message => this.showStatus(message),
		});
	}
	private get gitHost(): GitHost {
		return {
			quickInput: this.quickInput.service,
			requireHead: async () => {
				const head = await this.git.refreshHead();
				if (!head) {
					// The view says why Git does not work and lets the user, e.g., trust the repository.
					this.showSourceControl();
				}
				return head;
			},
			ask: question => this.askInGit(question),
			notify: message => this.notify('info', message),
			showStatus: message => this.showStatus(message),
		};
	}
	private async askInGit({ message, detail, answers }: Question): Promise<string | undefined> {
		const answer = await this.ask(message, detail, [...answers, CANCEL]);
		return answer === CANCEL ? undefined : answer;
	}
	private createSourceControl(): SourceControlView {
		return new SourceControlView(this.services, this.git, this.gitActions, {
			quickInput: this.quickInput.service,
			focus: () => this.showSourceControl(),
			showMenu: menu => this.openContextMenu(menu),
			showMenuAt: (menu, { x, y }) => this.openContextMenu(menu, { origin: { x: views.ACTIVITY_WIDTH + x, y: TITLE_BAR_ROWS + y } }),
			navigate: action => this.navigate(action),
			reportError: error => this.reportError(error),
			execute: command => this.executeCommand(command),
			keyLabel: command => this.keybindings.label(command),
		});
	}

	private async openDiff(source: DiffSource, moveFocus: boolean): Promise<void> {
		try {
			const editor = await DiffEditor.create(source, this.services, this.languages);
			editor.onDidChange(() => this.requestRender());
			this.addTab(editor);
			this.activate(editor, moveFocus);
		} finally {
			if (source.modified instanceof TextDocument) {
				this.releaseDocument(source.modified);
			}
		}
	}
	private reloadDiffs(): void {
		for (const tab of this.tabs) {
			if (tab instanceof DiffEditor) {
				this.run(tab.reload());
			}
		}
	}

	/** The changes that a command concerns: from the list when it has the focus, and otherwise in the file from the active tab. */
	get targetChanges(): readonly GitChange[] {
		return this.hasSourceControlFocus && this.scm.isChangeListFocused ? this.scm.focusedChanges : this.git.changesIn(this.activeFile);
	}
	async openChange(): Promise<void> {
		if (this.hasSourceControlFocus && this.scm.isChangeListFocused) {
			await this.navigate(this.scm.openFocused(true));
			return;
		}
		await this.loadGit();
		const change = this.targetChanges.find(({ group }) => group === 'workingTree') ?? this.targetChanges[0];
		if (change) {
			await this.navigate(this.gitActions.openChange(change, true));
		} else {
			this.showStatus('There are no changes in this file');
		}
	}
	async openChangedFile(): Promise<void> {
		const uri = this.hasSourceControlFocus && this.targetChanges[0] ? this.git.uriOf(this.targetChanges[0].path) : this.activeFile;
		if (uri) {
			// From a comparison the file opens at the same place.
			await this.navigate(this.openListedFile(uri, this.hasSourceControlFocus ? undefined : this.diffEditor?.modifiedSelection));
		}
	}
	/** Performs an action on the changes that the command concerns. */
	async changeInGit(action: 'stage' | 'unstage' | 'discard'): Promise<void> {
		await this.loadGit();
		await this.gitActions[action](this.targetChanges);
	}
	async changeAllInGit(action: 'stage' | 'unstage' | 'discard'): Promise<void> {
		await this.loadGit();
		await this.gitActions[action]((this.git.status?.changes ?? []).filter(({ group }) => group !== 'merge'));
	}
	/** Returns `true` when the commit was made. */
	async commit(options: CommitOptions): Promise<boolean> {
		await this.loadGit();
		return this.scm.commit(options);
	}
	commitAndPush(options: CommitOptions, isForced = false): Promise<void> {
		return this.remotes.commitAndPush(() => this.commit(options), isForced);
	}

	/** Goes to the commit history. */
	async showHistory(): Promise<void> {
		this.showSourceControl();
		await this.navigate(this.loadGit());
		this.scm.focusHistory();
	}
	async pickHistoryScope(): Promise<void> {
		await this.showHistory();
		await this.pickIn(() => this.scm.history.pickScope());
	}
	/** `Enter` on a list. Separate commands open the list of changes and search results. */
	async openListItem(): Promise<void> {
		if (this.hasExplorerFocus) {
			await this.openFocused(true);
		} else {
			await this.navigate(this.hasTimelineFocus ? this.timeline.openFocused(true) : this.scm.history.openFocused(true));
		}
	}
	/** An arrow from the end of the file tree goes to the file history below it, and from the start of the history it goes back. */
	moveInList(delta: 1 | -1): void {
		const { explorer } = this;
		if (this.hasTimelineFocus) {
			if (!this.timeline.moveBy(delta) && delta === -1) {
				this.showSideBar('explorer');
			}
		} else if (
			delta === 1 &&
			explorer &&
			this.hasExplorerFocus &&
			this.timeline.isAvailable &&
			explorer.focused === explorer.items.at(-1)
		) {
			this.timeline.focusFirst();
			this.focusTimeline();
		} else {
			this.list?.move(delta);
		}
	}

	//#region File history
	private createTimeline(): TimelineView {
		return new TimelineView(this.theme, this.git, {
			focus: () => this.focusTimeline(),
			showMenu: menu => this.openContextMenu(menu),
			openChange: (range, change, moveFocus) => this.gitActions.openCommitChange(range, change, moveFocus),
			navigate: action => this.navigate(action),
			run: action => this.run(action),
		});
	}
	private focusTimeline(): void {
		this.showSideBar('explorer');
		this.isInTimeline = true;
	}
	/** The history of the file selected in the Explorer or from the active tab. */
	async openTimeline(): Promise<void> {
		const isFolder = this.hasExplorerFocus && this.explorer?.focused?.isDirectory,
			file = isFolder ? undefined : this.resourceFor(undefined);
		if (!(await this.navigate(this.git.refreshHead())) || !this.explorer) {
			// The view says why Git does not work and lets the user, e.g., trust the repository.
			this.showSourceControl();
			return;
		}
		if (file) {
			this.timeline.setFile(file);
		}
		this.timeline.open();
		this.focusTimeline();
	}
	//#endregion
	/** The commit on which the menu was opened, and without a menu the one selected in the history of the repository or file. */
	private commitFor(context: unknown): GitCommit | undefined {
		if (context instanceof CommitRow || context instanceof TimelineCommit) {
			return context.commit;
		}
		if (this.hasTimelineFocus) {
			return this.timeline.focusedCommit?.commit;
		}
		return this.hasSourceControlFocus && this.scm.isHistoryFocused ? this.scm.history.focusedCommit?.commit : undefined;
	}
	/** Performs an action on a commit. When none is selected, the action asks for an identifier. */
	changeCommit(context: unknown, action: 'revert' | 'cherryPick' | 'reset'): Promise<void> {
		const commit = this.commitFor(context);
		// A question about a merge commit should get the keys right away, so we wait for the field only when it appears.
		return commit ? this.commits[action](commit) : this.pickIn(() => this.commits[action]());
	}
	async checkoutCommit(context: unknown): Promise<void> {
		const commit = this.commitFor(context);
		if (commit) {
			await this.branches.checkoutCommit(commit);
		}
	}
	/** Opens from disk the file that the selected commit changed. */
	async openFileFromHistory(): Promise<void> {
		const { focused } = this.scm.history;
		if (focused.kind === 'change') {
			await this.navigate(this.openListedFile(this.git.uriOf(focused.change.path), undefined));
		}
	}
	/**
	 * These actions always start with a list or a field. From the palette a tag and a branch are created at the current place of the
	 * history.
	 */
	createTag(context: unknown): Promise<void> {
		return this.pickIn(() => this.commits.createTag(context instanceof CommitRow ? context.commit : undefined));
	}
	createBranch(context: unknown): Promise<void> {
		return this.pickIn(() => (context instanceof CommitRow ? this.branches.createAt(context.commit) : this.branches.create(false)));
	}
	compareCommit(context: unknown): Promise<void> {
		return this.pickIn(() => this.commits.compare(this.commitFor(context)));
	}
	compareCommitWithRemote(context: unknown): Promise<void> {
		return this.commits.compareWithRemote(this.commitFor(context));
	}
	copyCommit(context: unknown, part: 'id' | 'message'): void {
		this.copyText(this.commitFor(context)?.[part] ?? '');
	}

	/** From the palette the command works also when the view has not been on the screen yet. */
	private async loadGit(): Promise<void> {
		if (!this.git.status) {
			await this.git.refresh();
		}
		if (!this.git.status) {
			// The view says why Git does not work and lets the user, e.g., trust the repository.
			this.showSourceControl();
		}
	}
	//#endregion

	//#region Selection list
	/** Opens the list for the given prefix, e.g. `>` for the command palette. */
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

	/** Copies from the editor or a text field. From the command palette it concerns the active tab. */
	copy(): void {
		const editor = this.clipboardTarget;
		if (!editor || editor.isPassword) {
			return;
		}
		const { viewModel } = editor,
			copiesWholeLine = editor.getOption(EditorOption.emptySelectionClipboard);
		const { sourceText } = viewModel.getPlainTextToCopy(viewModel.getSelections(), copiesWholeLine, false);
		this.copyText(Array.isArray(sourceText) ? sourceText.join('\n') : sourceText);
	}

	copyPath(resource: URI | undefined): void {
		this.copyText(resource?.path ?? '');
	}
	/** A file from outside the open folder has only a full path. */
	copyRelativePath(resource: URI | undefined): void {
		if (resource && this.explorer?.contains(resource)) {
			this.copyText(this.pathSegments(resource).join('/'));
		} else {
			this.copyPath(resource);
		}
	}

	/** Empty text does not change the clipboard. */
	copyText(text: string): void {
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
		if (!this.clipboardTarget?.isPassword) {
			this.copy();
			this.clipboardTarget?.trigger('keyboard', 'cut', undefined);
		}
	}

	paste(text = this.clipboard): void {
		this.clipboardTarget?.trigger('keyboard', 'paste', { text });
	}

	toggleMultiCursorModifier(): Promise<void> {
		const key = 'editor.multiCursorModifier';
		return this.settings.updateValue(key, this.settings.read(key) === 'alt' ? 'ctrlCmd' : 'alt');
	}

	private get clipboardTarget(): TerminalCodeEditor | undefined {
		return this.focusedInput ?? this.activeEditor;
	}

	hideNotification(): void {
		this.notifications.shift();
		this.scheduleNotificationEnd();
		this.requestRender();
	}
	//#endregion

	notify(severity: views.Severity, message: string): void {
		this.log.notification(severity, message);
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

	/** Shows a window and waits for a choice. Escape means no answer. */
	private ask(message: string, detail: string, buttons: readonly string[]): Promise<string | undefined> {
		this.log.event('question', { message, buttons });
		return new Promise(resolve => {
			const dialog: OpenDialog = {
				message,
				detail,
				buttons,
				focusedButton: 0,
				answer: button => {
					this.log.event('answer', { message, button });
					this.dialog = this.waitingDialogs.shift();
					this.requestRender();
					resolve(button);
				},
				buttonTarget: index => ({
					press: () => {
						if (this.dialog) {
							this.dialog.focusedButton = index;
						}
					},
					click: () => this.dialog?.answer(buttons[index]),
				}),
			};
			if (this.dialog) {
				this.waitingDialogs.push(dialog);
			} else {
				this.dialog = dialog;
			}
			this.requestRender();
		});
	}

	/** Opens a file chosen from a list, which may have been made before someone deleted the file. */
	private async openListedFile(uri: URI, range: IRange | undefined, moveFocus = true): Promise<TextDocument | undefined> {
		if (!(await this.isFile(uri))) {
			this.recentFiles = this.recentFiles.filter(file => file.path !== uri.path);
			this.fail(`Unable to open '${nameOf(uri)}': File not found`);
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
		// An open file may not have been created on disk yet.
		return stat ? stat.isFile : this.documents.some(document => document.uri.path === uri.path);
	}

	private async openFile(uri: URI, moveFocus = true): Promise<TextDocument | undefined> {
		const document = await this.getDocument(uri);
		if (document) {
			// Until now the file may have been only in a comparison.
			if (!this.tabs.includes(document)) {
				this.addTab(document);
			}
			this.activate(document, moveFocus);
		}
		return document;
	}

	/** An open file, also without a tab of its own. Loads it if it is not open yet. */
	private async getDocument(uri: URI): Promise<TextDocument | undefined> {
		const key = uri.toString(),
			opened = this.findDocument(uri);
		if (opened) {
			return opened;
		}
		const opening = this.opening.get(key) ?? this.loadDocument(uri).finally(() => this.opening.delete(key));
		this.opening.set(key, opening);
		return opening;
	}

	private async loadDocument(uri: URI): Promise<TextDocument | undefined> {
		try {
			const document = await TextDocument.open(uri, this.connection.files, this.services, this.languages);
			this.addDocument(document);
			return document;
		} catch (error) {
			this.fail(`Unable to open '${nameOf(uri)}': ${error.message}`);
			return undefined;
		}
	}

	private addDocument(document: TextDocument): void {
		this.log.event('file opened', { file: document.uri.path, characters: document.editor.model.getValueLength() });
		this.documents.push(document);
		this.watchDocument(document);
	}

	private watchDocument(document: TextDocument): void {
		document.editor.onDidChange(() => this.requestRender());
		document.onDidChangeState(() => {
			this.autoSave.update(document);
			this.requestRender();
		});
		if (!document.isUntitled) {
			const watcher = this.connection.files.watch(document.uri, { recursive: false, excludes: [] });
			// The server starts watching a moment after the content was read, and it does not report what changed in between.
			const check = setTimeout(() => void this.refreshDocument(document), WATCH_START_MS);
			this.fileWatchers.set(
				document,
				toDisposable(() => {
					clearTimeout(check);
					watcher.dispose();
				}),
			);
		}
		this.didOpenDocument.fire(document);
	}

	private stopWatching(document: TextDocument): void {
		this.autoSave.forget(document);
		this.fileWatchers.get(document)?.dispose();
		this.fileWatchers.delete(document);
	}

	private findDocument(uri: URI): TextDocument | undefined {
		return this.documents.find(document => document.uri.toString() === uri.toString());
	}

	private documentsIn(resource: URI): TextDocument[] {
		return this.documents.filter(({ uri }) => uri.toString() === resource.toString() || isInFolder(uri, resource));
	}

	/**
	 * The comparison concerns the file under the old address, so it closes. When it was the only tab with this file, an ordinary tab
	 * replaces it, so that unsaved changes do not disappear.
	 */
	private closeDiffsOf(document: TextDocument): void {
		const diffs = this.tabsOf(document).filter(tab => tab !== document);
		if (diffs[0] && !this.tabs.includes(document)) {
			this.tabs.splice(this.tabs.indexOf(diffs[0]), 0, document);
			this.history = this.history.flatMap(tab => (tab === diffs[0] ? [document, tab] : [tab]));
		}
		diffs.forEach(diff => this.removeTab(diff));
	}

	/** The tab stays in its place but shows the file under the new address. */
	private async replaceDocument(document: TextDocument, uri: URI, written?: WrittenCopy): Promise<void> {
		const next = await document.withUri(uri, this.languages, written);
		this.closeDiffsOf(document);
		const index = this.tabs.indexOf(document);
		if (index < 0) {
			// The user has already closed the tab.
			next.dispose();
			return;
		}
		this.tabs[index] = next;
		this.documents[this.documents.indexOf(document)] = next;
		this.history = this.history.map(tab => (tab === document ? next : tab));
		if (!written) {
			// After a rename the file no longer exists under the old address.
			this.recentFiles = this.recentFiles.filter(file => file.path !== document.uri.path);
		}
		this.rememberFile(uri);
		carryFind(document.editor, next.editor);
		this.stopWatching(document);
		document.dispose();
		this.watchDocument(next);
		this.requestRender();
	}

	private async moveDocuments(source: URI, target: URI): Promise<void> {
		for (const document of this.documentsIn(source)) {
			await this.replaceDocument(document, target.with({ path: target.path + document.uri.path.slice(source.path.length) }));
		}
	}

	/** A new tab appears after the active one. */
	private addTab(tab: Tab): void {
		this.tabs.splice(this.activeTab ? this.tabs.indexOf(this.activeTab) + 1 : this.tabs.length, 0, tab);
	}

	private activate(tab: Tab, moveFocus: boolean): void {
		const previous = this.lastEditor,
			editor = editorOf(tab);
		this.history = [tab, ...this.history.filter(candidate => candidate !== tab)];
		if (editor && previous && previous !== editor) {
			carryFind(previous, editor);
		}
		if (isDocument(tab)) {
			this.rememberFile(tab.uri);
			this.revealing = this.explorer?.reveal(tab.uri);
		}
		// A change from the history may have concerned the file under an earlier name, and the list should stay as it was.
		if (!(tab instanceof DiffEditor) || tab.document) {
			this.timeline.setFile(fileOf(tab));
		}
		if (moveFocus) {
			this.focusEditor();
		}
		this.requestRender();
	}

	/** Moving the focus closes the selection list, as in VS Code. */
	private setFocus(part: Part): void {
		// A maximized panel covers the editor, so focus in the editor restores the ordinary layout.
		this.isPanelMaximized &&= part !== 'editor';
		this.isSideBarPeeked &&= part !== 'sideBar';
		this.quickInput.cancel(QuickInputHideReason.Blur);
		this.menuBar.close();
		if (part !== 'sideBar') {
			this.fileOperations.cancelEdit();
		}
		this.focusedPart = part;
		this.requestRender();
	}

	private registerQuickAccess(): IDisposable {
		const { services, connection } = this;
		const dialogs = { error: async (message: string, detail?: string) => this.fail(detail ? `${message}: ${detail}` : message) };
		const palette = this._register(
			new CommandPalette(services, this.keybindings.service, this.commands, dialogs as unknown as IDialogService),
		);
		const quickOpen = this._register(
			new QuickOpen({
				folder: () => this.explorer?.root.uri,
				recentFiles: () => this.recentFiles,
				open: (file, range) => void this.navigate(this.openListedFile(file, range)).catch(error => this.fail(error.message)),
				isFile: path => this.isFile(serverUri(path)),
				fileUri: serverUri,
				search: (folder, pattern, cacheKey, token) =>
					connection.search('files', { folder: folder.path, pattern, cacheKey, ...fileSearchScope(this.settings) }, token),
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

	//#region Settings and keyboard shortcuts
	async openSettingsFile(owner: SettingsOwner): Promise<void> {
		const file = await this.settings.ensureFile(owner);
		if (file) {
			await this.navigate(this.openFile(file));
		} else {
			this.fail('Open a folder first.');
		}
	}

	selectTheme(): Promise<void> {
		return this.pickIn(() => pickTheme(this.theme, this.settings, this.quickInput.service));
	}

	openKeybindings(): void {
		let editor = this.tabs.find(tab => tab instanceof KeybindingsEditor);
		if (!editor) {
			editor = new KeybindingsEditor(this.services, this.keybindings, this.userKeybindings, this.keybindingsEditing, {
				copy: text => this.copyText(text),
				reportError: message => this.fail(message),
				navigate: change => this.navigate(change),
			});
			editor.onDidChange(() => this.requestRender());
			this.addTab(editor);
		}
		this.activate(editor, true);
	}

	async openKeybindingsFile(): Promise<void> {
		await this.userKeybindings.ensureFile();
		await this.navigate(this.openFile(this.userKeybindings.resource));
	}

	private createKeybindingsEditing(): KeybindingsEditingService {
		const { files } = this.connection,
			{ resource } = this.userKeybindings;
		return createKeybindingsEditing(resource, this.keybindings.service, {
			files,
			openedDocument: () => this.documents.find(({ uri }) => uri.path === resource.path),
			loadDocument: () => TextDocument.open(resource, files, this.services, this.languages),
		});
	}
	//#endregion

	private rememberFile(uri: URI): void {
		if (uri.scheme === Schemas.untitled) {
			return;
		}
		this.recentFiles = [uri, ...this.recentFiles.filter(file => file.path !== uri.path)].slice(0, MAX_RECENT_FILES);
	}

	/** As in VS Code, files that are gone disappear from the recently opened ones. A file that was moved is found under its new address. */
	private forgetDeletedFiles(event: FileChangesEvent): void {
		this.recentFiles = this.recentFiles.filter(file => !event.contains(file, FileChangeType.DELETED));
	}

	private refreshDocuments(event: FileChangesEvent): void {
		for (const document of this.documents) {
			if (event.affects(document.uri)) {
				void this.refreshDocument(document);
			}
		}
	}
	private async refreshDocument(document: TextDocument): Promise<void> {
		await document.refresh().catch(error => this.reportError(error));
	}

	//#region Keyboard
	/**
	 * Keys pressed while a folder is expanding or a file is opening wait for the result, because they concern the new view. Typing in the
	 * editor never waits for the server.
	 */
	private async drainInput(): Promise<void> {
		if (this.isWaiting) {
			return;
		}
		while (this.inputQueue.length) {
			// Accepting a list item may start another navigation, e.g. opening a file.
			while (this.navigation) {
				const { navigation } = this;
				this.isWaiting = true;
				await Promise.race([navigation, new Promise(resolve => setTimeout(resolve, NAVIGATION_WAIT_MS))]);
				if (this.navigation === navigation) {
					this.navigation = undefined;
				}
				this.isWaiting = false;
			}
			if (this.revealing && this.hasExplorerFocus) {
				// This does not hold up typing, but a key in the Explorer already concerns the open file.
				void this.navigate(this.revealing);
				this.revealing = undefined;
				continue;
			}
			this.handleInput(this.inputQueue.shift()!);
		}
		this.requestRender();
	}

	/** The following keys wait for the result, because they concern the new view. */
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
		if (event !== this.requeuedInput) {
			this.log.input(event, this.focusedInput?.isPassword === true);
		}
		if (event.type === 'mouse') {
			this.handleMouse(event);
			return;
		}
		if (event.type === 'wheel') {
			this.handleWheel(event);
			return;
		}
		if (event.type === 'focus') {
			if (!event.isFocused) {
				this.autoSave.windowLostFocus();
			}
			return;
		}
		const wasDropping = (this.draggedItem?.dropFolder ?? this.draggedTab?.dropIndex) !== undefined;
		// The key may have closed the view in which a drag was in progress.
		this.mouse.cancel();
		this.statusMessage = '';
		if (wasDropping && event.type === 'key' && event.key === 'escape') {
			// Escape only cancels the move.
			return;
		}
		if (this.dialog) {
			if (event.type === 'key') {
				this.handleDialogKey(event);
			}
		} else if (this.menuBar.isOpen) {
			this.handleMenuInput(event);
		} else if (this.hasExplorerFocus && !this.keybindings.isChordPending && this.fileOperations.handleInput(event)) {
			this.requestRender();
		} else if (this.hasEditorFocus && this.activeEditor?.header?.handleInput(event)) {
			this.keybindings.cancelChord();
			this.requestRender();
		} else if (this.hasEditorFocus && !this.keybindings.isChordPending && this.keybindingsEditor?.handleInput(event)) {
			this.requestRender();
		} else if (this.hasSearchFocus && !this.keybindings.isChordPending && this.search.handleInput(event)) {
			this.requestRender();
		} else if (this.hasSourceControlFocus && !this.keybindings.isChordPending && this.scm.handleInput(event)) {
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
		} else if (event.type === 'text') {
			this.type(event.text);
		} else if (event.type === 'paste') {
			this.keybindings.cancelChord();
			// The terminal sends pasted line endings as a carriage return.
			this.focusedInput?.trigger('keyboard', 'paste', { text: event.text.replace(/\r\n?/g, '\n') });
		}
	}

	/** Puts back the part of the typed text that concerns what its beginning has just opened. */
	private requeue(text: string): void {
		this.requeuedInput = { type: 'text', text };
		this.inputQueue.unshift(this.requeuedInput);
	}

	private handleMenuInput(event: InputEvent): void {
		if (event.type === 'key') {
			this.menuBar.handleKey(event);
		} else if (event.type === 'text') {
			const [char, ...rest] = Array.from(event.text);
			if (rest.length) {
				// The first letter may have chosen a command, so the rest already concerns what it opened.
				this.requeue(rest.join(''));
			}
			if (char === ' ') {
				this.menuBar.handleKey(characterKey(char));
			} else {
				this.menuBar.pressMnemonic(char!);
			}
		}
		this.requestRender();
	}

	/** An ordinary character in a text field is a command only when the user assigned it. */
	private type(text: string): void {
		const chars = Array.from(text),
			index = chars.findIndex(char => this.keybindings.isUserKey(characterKey(char)));
		const plain = index < 0 ? text : chars.slice(0, index).join('');
		if (plain) {
			this.focusedInput?.trigger('keyboard', 'type', { text: plain });
		}
		if (index < 0) {
			return;
		}
		const rest = chars.slice(index + 1).join('');
		if (rest) {
			this.requeue(rest);
		}
		if (!this.handleKey(characterKey(chars[index]!))) {
			this.focusedInput?.trigger('keyboard', 'type', { text: chars[index] });
		}
	}

	/** A character is a key, not text, when it completes a two-part shortcut or there is no field for it to go to. */
	private handleCharacterKey(text: string): void {
		const [char, ...rest] = Array.from(text);
		if (rest.length) {
			// The rest may already be text or concern the view opened by the first character.
			this.requeue(rest.join(''));
		}
		this.handleKey(characterKey(char!));
	}

	/** Returns `false` when the key ran nothing. */
	private handleKey(event: KeyEvent): boolean {
		this.updateContextKeys();
		const resolution = this.keybindings.resolve(event);
		if (resolution.kind === 'command') {
			// The second part of a shortcut never goes to the shell, because the shell did not get the first one either. VS Code does the
			// same.
			const isForShell = this.hasPanelFocus && !resolution.isChord && !COMMANDS_SKIPPING_SHELL.has(resolution.id);
			if (isForShell && this.panel.sendKey(event)) {
				return true;
			}
			this.run(this.executeCommand(resolution.id, resolution.args));
		} else if (resolution.kind === 'chord') {
			this.statusMessage = `(${resolution.label}) was pressed. Waiting for second key of chord...`;
		} else if (resolution.failedChord) {
			this.statusMessage = `The key combination (${resolution.failedChord}) is not a command.`;
		} else if (this.hasPanelFocus) {
			this.panel.sendKey(event);
		} else if (event.key === 'enter' && this.focusedInput?.isSingleLine === false) {
			this.focusedInput.trigger('keyboard', 'type', { text: '\n' });
		} else {
			return false;
		}
		return true;
	}

	/** Runs a command from a shortcut or from the palette. */
	private async executeCommand(id: string, ...args: unknown[]): Promise<void> {
		// The palette item that says that nothing was found has an empty identifier.
		if (!id) {
			return;
		}
		const command = CommandsRegistry.getCommand(id);
		if (!command) {
			throw new Error(`command '${id}' not found`);
		}
		await this.perform(id, args[0], () => this.services.instantiation.invokeFunction(command.handler, ...args));
	}

	/**
	 * Editor actions from the menu, e.g. duplicating a line, concern the file also when the focus is in a text field. In VS Code fields are
	 * not editors, so this happens by itself, and here such an action would change the content of the field.
	 */
	private async executeMenuCommand(id: string, context: unknown): Promise<void> {
		if (this.focusedInput?.isSimpleWidget && isEditorAction(id)) {
			await this.perform(id, context, () => this.activeEditor?.getAction(id)?.run());
		} else {
			await this.executeCommand(id, context);
		}
	}

	private async perform(id: string, context: unknown, command: () => unknown): Promise<void> {
		// From the palette and menus: closing them changed the focus, and the command's conditions depend on it.
		this.updateContextKeys();
		await this.log.command(id, this.resourceFor(context)?.path, () => {
			const result = command();
			// Find moves the focus asynchronously, although it waits for nothing. The next key should already go to the new place.
			if (result instanceof Promise && !this.navigation) {
				void this.navigate(Promise.race([result, new Promise(resolve => setImmediate(resolve))])).catch(() => undefined);
			}
			return result;
		});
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
			isExplorerFocused = this.hasExplorerFocus && !this.explorer?.edit,
			keybindingsEditor = this.hasEditorFocus ? this.keybindingsEditor : undefined;
		contextKeys.createKey<boolean>('filesExplorerFocus', false).set(isExplorerFocused);
		contextKeys.createKey<boolean>('timelineFocus', false).set(this.hasTimelineFocus);
		contextKeys
			.createKey<boolean>('explorerResourceIsFolder', false)
			.set(isExplorerFocused && this.explorer?.focused?.isDirectory === true);
		contextKeys
			.createKey<boolean>('listFocus', false)
			.set(
				isExplorerFocused ||
					this.hasTimelineFocus ||
					(this.hasSearchFocus && !this.search.focusedInput) ||
					(this.hasSourceControlFocus && this.scm.isListFocused) ||
					(keybindingsEditor?.isListFocused ?? false),
			);
		updateKeybindingsContextKeys(contextKeys, keybindingsEditor);
		this.search.updateContextKeys(this.hasSearchFocus);
		this.scm.updateContextKeys(this.hasSourceControlFocus);
		contextKeys.createKey<boolean>('textCompareEditorActive', false).set(this.diffEditor !== undefined);
		contextKeys.createKey<boolean>('terminalFocus', false).set(this.hasPanelFocus);
		contextKeys.createKey<boolean>('terminalTextSelected', false).set(this.panel.hasSelection);
		contextKeys.createKey<boolean>('sideBarVisible', false).set(this.isSideBarVisible);
		contextKeys.createKey<boolean>('notificationToastsVisible', false).set(this.notifications.length > 0);
		contextKeys.createKey<boolean>('editorIsOpen', false).set(this.activeTab !== undefined);
		contextKeys.createKey<boolean>('explorerResourceCut', false).set(this.fileOperations.cutItem !== undefined);
		contextKeys.createKey<boolean>('fileCopied', false).set(this.fileOperations.canPaste);
		this.updateMenuContextKeys(isExplorerFocused);
		this.updateTabContextKeys(this.activeTab);
		EditorContextKeys.textInputFocus.bindTo(contextKeys).set(this.focusedInput !== undefined);
		// The place where the user types decides. A read-only comparison may be open next to the text field.
		EditorContextKeys.readOnly.bindTo(contextKeys).set(this.clipboardTarget?.getOption(EditorOption.readOnly) ?? false);
		this.quickInput.updateContextKeys();
		if (this.activeEditor) {
			this.activeEditor.updateContextKeys(this.hasEditorFocus);
		} else {
			EditorContextKeys.editorTextFocus.bindTo(contextKeys).set(false);
			EditorContextKeys.focus.bindTo(contextKeys).set(false);
			EditorContextKeys.columnSelection.bindTo(contextKeys).set(false);
		}
	}

	/** The availability of items in the bar menus depends on these keys. */
	private updateMenuContextKeys(isExplorerFocused: boolean): void {
		const { contextKeys } = this.services,
			{ active, explorer } = this;
		contextKeys.createKey<string>('workbenchState', 'empty').set(explorer ? 'folder' : 'empty');
		contextKeys.createKey<boolean>('fileIsOpen', false).set(active !== undefined);
		contextKeys.createKey<boolean>('activeEditorCanRevert', false).set(active?.isUntitled === false);
		contextKeys.createKey<boolean>('dirtyWorkingCopies', false).set(this.documents.some(document => document.isDirty));
		contextKeys
			.createKey<boolean>('explorerItemSelected', false)
			.set(isExplorerFocused ? explorer?.focused?.parent !== undefined : active !== undefined && (explorer?.contains(active.uri) ?? false));
	}

	/** The items of the tab menu depend on these keys. As in VS Code, while the menu is being opened they describe the clicked tab. */
	private updateTabContextKeys(tab: Tab | undefined): void {
		const { contextKeys } = this.services,
			file = fileOf(tab);
		contextKeys.createKey<number>('groupEditorsCount', 0).set(this.tabs.length);
		contextKeys.createKey<boolean>('activeEditorIsLastInGroup', false).set(tab === this.tabs.at(-1));
		contextKeys.createKey<boolean>('activeEditorIsDirty', false).set(tab?.isDirty ?? false);
		contextKeys.createKey<boolean>('isFileSystemResource', false).set(file !== undefined);
		contextKeys.createKey<boolean>('editorIsInFolder', false).set(file !== undefined && (this.explorer?.contains(file) ?? false));
	}

	private showStatus(message: string): void {
		this.statusMessage = message;
		this.requestRender();
	}

	/** Performs an operation that nobody waits for. */
	private run(action: Promise<unknown>): void {
		void action.catch(error => this.reportError(error));
	}
	/** The user canceling, e.g. at a password question, is not an error, and neither is quitting before everything is loaded. */
	private reportError(error: Error): void {
		if (!isCancellationError(error)) {
			this.fail(error.message);
		}
	}
	//#endregion

	//#region Mouse
	private handleMouse(event: MouseEvent): void {
		if (event.action === 'press') {
			this.statusMessage = '';
			this.keybindings.cancelChord();
			this.mousePosition = event;
			this.activityHover.reset();
			// The drawn frame decides what a click hits, and earlier keys may have already changed the window state.
			this.renderNow();
			if (this.overlay && !isInside(this.overlay, event) && !this.overlay.dismiss(event)) {
				this.mouse.cancel();
				this.requestRender();
				return;
			}
		}
		this.mouse.handle(event);
		this.requestRender();
	}

	private handleWheel(event: WheelEvent): void {
		const lines = event.deltaY * WHEEL_LINES,
			columns = event.deltaX * WHEEL_LINES;
		const part = this.partAt(event);
		if (this.overlay) {
			this.overlay.scroll?.(lines);
		} else if (part === 'panel') {
			this.panel.scroll({ ...event, x: event.x - this.editorX, y: event.y - this.panelY }, lines);
		} else if (part === 'sideBar') {
			this.scrollSideBar(lines, event.y - TITLE_BAR_ROWS);
		} else if (part === 'editor') {
			// Terminals without a horizontal wheel scroll sideways with Shift, like browsers.
			this.activeEditor?.scroll(event.shift ? 0 : lines, event.shift ? lines : columns);
			this.keybindingsEditor?.scroll(lines);
		}
		this.requestRender();
	}

	/** The wheel scrolls the list that is under the pointer. */
	private scrollSideBar(lines: number, y: number): void {
		if (this.sideBarView === 'explorer') {
			(y >= this.bodyRows - this.timelineRows ? this.timeline : this.explorer)?.scroll(lines);
		} else {
			this.sideBarList?.scroll(lines, y);
		}
	}

	private targetAt(point: Point): MouseHit | undefined {
		const hit = this.terminal.screen.targetAt(point),
			part = this.partAt(point);
		if (hit || !part || (this.overlay && isInside(this.overlay, point))) {
			return hit;
		}
		// A place with nothing in it belongs to a part of the window and moves the focus to it.
		const press = ({ button }: MouseEvent): void => {
			this.setFocus(part);
			if (button === 'right' && part === 'editor' && !this.activeTab) {
				this.openContextMenu(MenuId.EmptyEditorGroupContext);
			}
		};
		return { target: { press }, origin: point };
	}

	private partAt({ x, y }: Point): Part | undefined {
		if (x < views.ACTIVITY_WIDTH || y < TITLE_BAR_ROWS || y >= TITLE_BAR_ROWS + this.bodyRows) {
			return undefined;
		}
		return x < this.editorX ? 'sideBar' : y >= this.panelY ? 'panel' : 'editor';
	}

	/** As in VS Code: clicking the icon of the visible view hides the side bar. */
	private activityTarget(view: SideBarView): MouseTarget {
		return new ActivityTarget(view, () => {
			if (this.isSideBarVisible && this.sideBarView === view && !this.isSideBarPeeked) {
				this.hideSideBar();
			} else if (this.canShow(view)) {
				this.showSideBar(view);
			}
		});
	}
	private handleHover(point: Point): void {
		const target = this.terminal.screen.targetAt(point)?.target;
		this.activityHover.move(target instanceof ActivityTarget ? (target.view as SideBarView) : undefined);
	}

	/**
	 * The left button goes to a tab and drags it, the middle one closes it, and the right one opens its menu. As in VS Code, the menu of a
	 * tab in the background does not go to it.
	 */
	private tabTargets(tab: Tab, index: number): { readonly target: MouseTarget; readonly closeTarget: MouseTarget } {
		const close = (): void => this.run(this.closeEditor(tab)),
			pressAnywhere = ({ button }: MouseEvent): void => {
				if (button === 'middle') {
					close();
				} else if (button === 'right') {
					this.openContextMenu(MenuId.EditorTitleContext, { tab });
				}
			};
		const press = (event: MouseEvent): void => {
			pressAnywhere(event);
			if (event.button === 'left') {
				this.activate(tab, true);
			}
		};
		return {
			target: new TabMouse(index, { press }, newIndex => this.moveTab(tab, newIndex)),
			closeTarget: new TabPlace(index, { press: pressAnywhere, click: close }),
		};
	}
	/** The bar after the last tab. */
	private get tabStripTarget(): MouseTarget {
		return new TabPlace(this.tabs.length - 1, {
			press: ({ button }) => {
				this.setFocus('editor');
				if (button === 'right') {
					this.openContextMenu(MenuId.EditorTabsBarContext);
				}
			},
		});
	}

	/**
	 * As in VS Code: a click opens the file, and the focus stays on the list; a double click moves it to the editor. A drag moves the item
	 * to another folder.
	 */
	private explorerTarget(explorer: Explorer, item: ExplorerItem): MouseTarget {
		return new ExplorerItemMouse(item, {
			press: ({ button }) => {
				this.fileOperations.cancelEdit();
				explorer.focus(item);
				this.setFocus('sideBar');
				if (button === 'right') {
					this.openContextMenu(MenuId.ExplorerContext);
				}
			},
			click: ({ clicks }) => this.run(this.openFocused(clicks > 1)),
			expand: folder => this.run(explorer.expand(folder)),
			scrollAtEdge: hovered => explorer.scrollAtEdge(hovered),
			drop: (dragged, folder) => this.run(this.fileOperations.drop(dragged, folder)),
		});
	}
	private get draggedItem(): ExplorerItemMouse | undefined {
		const { pressedTarget } = this.mouse;
		return pressedTarget instanceof ExplorerItemMouse ? pressedTarget : undefined;
	}
	private get draggedTab(): TabMouse | undefined {
		const { pressedTarget } = this.mouse;
		return pressedTarget instanceof TabMouse ? pressedTarget : undefined;
	}
	//#endregion

	//#region Drawing
	private requestRender(): void {
		this.scheduledRender ??= setImmediate(() => {
			this.scheduledRender = undefined;
			this.render();
		});
	}
	private renderNow(): void {
		clearImmediate(this.scheduledRender);
		this.scheduledRender = undefined;
		this.render();
	}

	private render(): void {
		const { screen, columns, rows } = this.terminal,
			{ theme } = this;
		const put = (x: number, y: number, lines: readonly Row[]): void => lines.forEach((line, i) => screen.put(x, y + i, line));
		this.overlay = undefined;
		// Only then can mouse movement change something, so otherwise it does not load the connection.
		this.terminal.setHoverReporting(!this.isSideBarVisible);
		const showsChanges = (this.isSideBarVisible && this.sideBarView === 'scm') || this.diffEditor !== undefined;
		this.git.setWatched(showsChanges ? 'changes' : 'head');
		this.autoSave.setFocused(this.hasEditorFocus ? this.active : undefined);
		this.terminal.setFocusReporting(this.autoSave.needsWindowFocus);
		if (columns < MIN_COLUMNS || rows < MIN_ROWS) {
			screen.put(0, 0, [{ text: 'Terminal too small', fg: theme.color('editor.foreground'), bg: theme.color('editor.background') }]);
			this.terminal.draw(undefined);
			return;
		}
		const { sideWidth, editorX, panelRows } = this,
			editorWidth = columns - editorX,
			editorAreaRows = this.bodyRows - panelRows;
		const activities = (Object.keys(ACTIVITY_ICONS) as SideBarView[]).map(view => ({
			icon: ACTIVITY_ICONS[view],
			isActive: this.isSideBarVisible && view === this.sideBarView,
			target: this.activityTarget(view),
		}));
		screen.put(0, 0, titleBar(theme, columns, this.title, this.barMenus));
		put(0, TITLE_BAR_ROWS, views.activityBar(theme, this.bodyRows, activities));

		let cursor: { x: number; y: number } | undefined;
		if (sideWidth) {
			const view = this.renderSideBar(sideWidth - views.SIDE_BAR_BORDER_WIDTH);
			put(views.ACTIVITY_WIDTH, TITLE_BAR_ROWS, views.withSideBarBorder(theme, view.rows));
			cursor = view.cursor && { x: views.ACTIVITY_WIDTH + view.cursor.x, y: TITLE_BAR_ROWS + view.cursor.y };
		}
		if (!editorAreaRows) {
			// A maximized panel takes the editor's place.
		} else if (this.activeTab) {
			screen.put(editorX, TITLE_BAR_ROWS, this.renderTabs(editorWidth));
			const view = this.renderTab(this.activeTab, editorWidth, editorAreaRows - TAB_ROWS),
				y = TITLE_BAR_ROWS + TAB_ROWS;
			put(editorX, y, view.rows);
			cursor ??= view.cursor && { x: editorX + view.cursor.x, y: y + view.cursor.y };
		} else {
			put(
				editorX,
				TITLE_BAR_ROWS,
				views.welcome(theme, editorWidth, editorAreaRows, [
					['Show All Commands', this.keybindings.label('workbench.action.showCommands')],
					['File Menu', this.keybindings.label('workbench.actions.menubar.focus')],
					['Open File or Folder', this.keybindings.label('workbench.action.files.openFileFolder')],
					['New File', this.keybindings.label('explorer.newFile')],
					['Go to File', this.keybindings.label('workbench.action.quickOpen')],
					['Find in Files', this.keybindings.label('workbench.action.findInFiles')],
					['Toggle Terminal', this.keybindings.label('workbench.action.terminal.toggleTerminal')],
					['Show Explorer', this.keybindings.label('workbench.view.explorer')],
					['Show Source Control', this.keybindings.label('workbench.view.scm')],
					['Toggle Side Bar', this.keybindings.label('workbench.action.toggleSidebarVisibility')],
					['Quit', this.keybindings.label('workbench.action.quit')],
				]),
			);
		}
		if (panelRows) {
			this.layoutPanel();
			const view = this.panel.render(this.hasPanelFocus),
				{ panelY } = this;
			put(editorX, panelY, view.rows);
			cursor ??= view.cursor && { x: editorX + view.cursor.x, y: panelY + view.cursor.y };
		}
		const statusY = TITLE_BAR_ROWS + this.bodyRows;
		screen.put(0, statusY, views.statusBar(theme, columns, this.dragMessage ?? this.statusMessage, this.statusItems(), this.gitItems));

		if (this.notifications[0]) {
			const { severity, message } = this.notifications[0],
				width = Math.min(MAX_NOTIFICATION_WIDTH, columns - 4),
				close: MouseTarget = { click: () => this.hideNotification() },
				box = views.notification(theme, width, severity, message).map(row => withTarget(row, close));
			put(columns - width - 1, statusY - box.length, box);
		}
		const quickInput = this.quickInput.render(columns, rows);
		if (quickInput) {
			this.overlay = {
				origin: { x: quickInput.x, y: 0 },
				width: rowWidth(quickInput.rows[0]!),
				height: quickInput.rows.length,
				dismiss: () => {
					this.quickInput.cancel(QuickInputHideReason.Blur);
					return true;
				},
				scroll: lines => this.quickInput.scroll(lines),
			};
			put(quickInput.x, 0, quickInput.rows);
			cursor = quickInput.cursor && { x: quickInput.x + quickInput.cursor.x, y: quickInput.cursor.y };
		}
		// After the selection list, because its field also has a menu.
		if (this.menuBar.isOpen) {
			const { origin } = this.menuBar,
				box = menu(theme, this.menuBar, rows - TITLE_BAR_ROWS),
				width = rowWidth(box[0]!);
			// At the edge of the window a menu moves so that all of it is visible.
			this.overlay = {
				origin: { x: Math.max(0, Math.min(origin.x, columns - width)), y: Math.max(0, Math.min(origin.y, rows - box.length)) },
				width,
				height: box.length,
				dismiss: ({ button, y }) => {
					this.menuBar.close();
					// The right button outside and the name of another menu on the bar open the next menu right away.
					return button === 'right' || y < TITLE_BAR_ROWS;
				},
				scroll: lines => this.menuBar.viewport.scroll(lines),
			};
			put(this.overlay.origin.x, this.overlay.origin.y, box);
			cursor = undefined;
		}
		const dialogWidth = Math.min(MAX_DIALOG_WIDTH, columns - 4),
			recorder = this.hasEditorFocus ? this.keybindingsEditor?.renderRecorder(dialogWidth) : undefined,
			box = this.dialog ? views.dialog(theme, dialogWidth, this.dialog) : recorder?.rows;
		if (box) {
			const x = Math.floor((columns - dialogWidth) / 2),
				y = Math.max(0, Math.floor((rows - box.length) / 3));
			this.overlay = {
				origin: { x, y },
				width: dialogWidth,
				height: box.length,
				dismiss: () => {
					// A question requires an answer, and recording a shortcut can be interrupted.
					if (!this.dialog) {
						this.keybindingsEditor?.cancelRecording();
					}
					return false;
				},
			};
			put(x, y, box);
			cursor = recorder ? { x: x + recorder.cursor.x, y: y + recorder.cursor.y } : cursor;
		}
		this.terminal.draw(cursor);
	}

	private get barMenus(): TitleBarMenu[] {
		return BAR_MENUS.map(({ name }) => {
			const isOpen = this.menuBar.barMenu?.name === name;
			const press = (): void => {
				// Clicking outside an open menu has already closed it.
				if (!isOpen) {
					this.openMenu(name);
				}
			};
			return { name, isOpen, target: { press } };
		});
	}

	private get title(): string {
		return [this.activeTab?.name, this.explorer?.root.name, APPLICATION_NAME].filter(Boolean).join(' - ');
	}

	/**
	 * The terminal cannot show a name next to the pointer, and the highlight may be hard to see, so the status bar describes the effect.
	 */
	private get dragMessage(): string | undefined {
		const { item, dropFolder } = this.draggedItem ?? {};
		return item && dropFolder && `Move '${item.name}' into '${dropFolder.name}'`;
	}

	private renderTabs(width: number): Row {
		const { index, dropIndex } = this.draggedTab ?? {};
		return views.tabs(this.theme, width, {
			items: this.tabs.map((tab, i) => ({
				name: tab.name,
				isActive: tab === this.activeTab,
				isDirty: tab.isDirty,
				...this.tabTargets(tab, i),
			})),
			endTarget: this.tabStripTarget,
			// Going right, the tab lands after the one whose place it takes, and going left, before it.
			dropBefore: index === undefined || dropIndex === undefined ? undefined : dropIndex + (dropIndex > index ? 1 : 0),
		});
	}

	private renderTab(tab: Tab, width: number, rows: number): RenderedView {
		if (!isDocument(tab)) {
			return tab.render(width, rows, this.hasEditorFocus);
		}
		tab.editor.layout(width, rows - BREADCRUMB_ROWS);
		const view = tab.editor.render(this.hasEditorFocus);
		return {
			rows: [views.breadcrumbs(this.theme, width, tab.isUntitled ? [tab.name] : this.pathSegments(tab.uri)), ...view.rows],
			cursor: view.cursor && { x: view.cursor.x, y: BREADCRUMB_ROWS + view.cursor.y },
		};
	}

	private renderSideBar(width: number): RenderedView {
		if (this.sideBarView === 'search') {
			return this.search.render(width, this.bodyRows, this.hasSearchFocus);
		}
		if (this.sideBarView === 'scm') {
			return this.scm.render(width, this.bodyRows, this.hasSourceControlFocus);
		}
		if (!this.explorer) {
			return { rows: [], cursor: undefined };
		}
		const { timelineRows } = this,
			{ rows, cursor } = this.renderExplorer(this.explorer, width, this.bodyRows - timelineRows);
		return { rows: [...rows, ...this.timeline.render(width, timelineRows, this.hasTimelineFocus)], cursor };
	}
	/** A collapsed file history leaves only the header, and an expanded one takes half the bar. */
	private get timelineRows(): number {
		return !this.timeline.isAvailable ? 0 : this.timeline.isExpanded ? Math.floor(this.bodyRows / 2) : 1;
	}

	private renderExplorer(explorer: Explorer, width: number, rows: number): RenderedView {
		const { items, focused, edit } = explorer;
		explorer.pageSize = Math.max(1, rows - views.SIDE_BAR_HEADER_ROWS);
		return views.sideBar(this.theme, rows, width, {
			title: explorer.root.name,
			isRootFocused: focused === explorer.root && !edit,
			items,
			focusedItem: focused,
			activePath: this.active?.uri.path,
			cutItem: this.fileOperations.cutItem,
			dropFolder: this.draggedItem?.dropFolder,
			hasFocus: this.hasSideBarFocus && !this.isTimelineActive,
			scrollTop: explorer.viewport.update(items.indexOf((edit?.item ?? focused)!), explorer.pageSize, items.length),
			target: item => this.explorerTarget(explorer, item ?? explorer.root),
			edit: edit && {
				item: edit.item,
				problem: edit.visibleProblem,
				render: inputWidth => edit.input.render(inputWidth, this.hasSideBarFocus),
			},
		});
	}

	private pathSegments(uri: URI): string[] {
		const root = this.explorer?.root.uri.path.replace(/\/?$/, '/');
		return (root && uri.path.startsWith(root) ? uri.path.slice(root.length) : uri.path.slice(1)).split('/');
	}

	private get gitItems(): views.StatusBarItem[] {
		const { head, activity } = this.git;
		return head
			? gitStatusItems(head, activity).map(({ text, command }) => ({
					text,
					target: command === undefined ? undefined : { click: () => this.run(this.executeCommand(command)) },
				}))
			: [];
	}
	private statusItems(): string[] {
		const editor = this.activeEditor;
		if (!editor) {
			return [];
		}
		const position = editor.getPosition(),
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
