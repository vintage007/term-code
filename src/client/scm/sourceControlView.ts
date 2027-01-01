import type { GitChange, GitOperation } from '../../shared/protocol.js';
import { MAX_GIT_CHANGES } from '../../shared/limits.js';
import { MenuId } from '../../upstream/commands.js';
import { Disposable, Emitter } from '../../upstream/editor.js';
import type { TerminalCodeEditor } from '../editor/codeEditor.js';
import { formAction } from '../editor/form.js';
import type { RenderedView } from '../editor/renderer.js';
import type { EditorServices } from '../editor/services.js';
import { TextArea } from '../editor/textInput.js';
import type { IQuickInputService } from '../../upstream/quickInput.js';
import { COMMIT_MENU } from '../menu/contextMenus.js';
import type { InputEvent } from '../terminal/input.js';
import type { MouseTarget, Point } from '../terminal/mouse.js';
import { fit, withTarget, type Row, type Span } from '../terminal/screen.js';
import { cellWidth, ellipsize, sanitize } from '../terminal/text.js';
import { ListViewport, type ListView } from '../workbench/list.js';
import { wrap } from '../workbench/views.js';
import { ChangeList, isGroup, type ChangeItem } from './changeList.js';
import type { CommitOptions, GitActions } from './gitActions.js';
import type { GitRepository, RepositoryState } from './gitRepository.js';
import { HistoryView } from './historyView.js';
import * as messages from './messages.js';
import { changeRow, wideButton, type ButtonState, type RowAction } from './renderer.js';
import { BRANCH_ICON, headLabel, PUBLISH_ICON, SYNC_ICON, syncLabel } from './statusItems.js';

const BACKGROUND = 'sideBar.background';
/** How many lines of the commit message are visible at once, like the default `scm.inputMaxLineCount` reduced to the terminal's size. */
const MAX_MESSAGE_ROWS = 6;
/** A menu opened from the keyboard does not cover the graph. */
const MENU_INDENT = 2;
/** The width of the margin on the left side of the button. */
const BUTTON_X = 1;
/** They decide which operation can be aborted. Names from VS Code, which has no reverting of commits. */
const OPERATION_KEYS: readonly (readonly [operation: GitOperation, key: string])[] = [
	['merge', 'gitMergeInProgress'],
	['rebase', 'gitRebaseInProgress'],
	['cherryPick', 'gitCherryPickInProgress'],
	['revert', 'gitRevertInProgress'],
];
const STAGE = '+',
	UNSTAGE = '-',
	DISCARD = '↶';

/** A place that can have the focus. */
type Stop = 'message' | 'commit' | 'list' | 'history' | 'trust';

export interface SourceControlHost {
	readonly quickInput: IQuickInputService;
	/** Shows this view and moves the focus to it. */
	focus(): void;
	/** Opens a menu at the place where the right mouse button was pressed. */
	showMenu(menu: MenuId): void;
	/** Opens a menu at the given place of this view. */
	showMenuAt(menu: MenuId, origin: Point): void;
	/** The following events wait for the result, because they already concern the open file. */
	navigate<T>(action: Promise<T>): Promise<T>;
	reportError(error: Error): void;
	execute(command: string): Promise<void>;
	/** The command's shortcut, the way lists show it. */
	keyLabel(command: string): string;
}

/** The button above the list of changes. */
interface MainButton {
	readonly label: string;
	/** Pressing it now does nothing. */
	readonly isDimmed: boolean;
	/** Next to it is the list of other kinds of commits. */
	readonly hasMenu: boolean;
	readonly press: () => Promise<unknown>;
}

export const ACCEPT_COMMIT = 'scm.acceptInput';

/**
 * The "Source Control" view on the side bar: the commit message, the list of changes and the history below it. Corresponds to
 * `scmViewPane.ts` from VS Code with one repository and a list of files.
 */
export class SourceControlView extends Disposable implements ListView {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	private readonly input: TextArea;
	private readonly list = new ChangeList();
	private readonly viewport = new ListViewport();
	readonly history: HistoryView;
	private stop: Stop = 'list';
	private listRows = 1;
	/** The line of the view where the history starts. */
	private historyY = 0;
	/** The line of the view with the "Commit" button. */
	private commitY = 0;
	private isCommitting = false;
	/** What is missing for a commit. */
	private problem: string | undefined;

	constructor(
		private readonly services: EditorServices,
		private readonly repository: GitRepository,
		private readonly actions: GitActions,
		private readonly host: SourceControlHost,
	) {
		super();
		this.input = this._register(new TextArea(services));
		this._register(
			this.input.onDidChange(() => {
				this.problem = undefined;
				this.didChange.fire();
			}),
		);
		this._register(this.input.editor.onDidChange(() => this.didChange.fire()));
		this._register(this.input.onWillFocus(() => this.focusStop('message')));
		this._register(repository.onDidChange(() => this.update()));
		this.history = this._register(
			new HistoryView(services.theme, repository, {
				quickInput: host.quickInput,
				focus: () => this.focusStop('history'),
				showMenu: menu => host.showMenu(menu),
				showMenuAtRow: menu => host.showMenuAt(menu, { x: MENU_INDENT, y: this.historyY + this.history.focusedRow + 1 }),
				openChange: (range, change, moveFocus) => actions.openCommitChange(range, change, moveFocus),
				navigate: action => host.navigate(action),
				run: action => this.run(action),
			}),
		);
		this._register(this.history.onDidChange(() => this.didChange.fire()));
	}

	//#region Focus
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.stop === 'message' ? this.input.editor : undefined;
	}
	get isListFocused(): boolean {
		return this.stop === 'list' || this.stop === 'history';
	}
	/** The focus is on the list of changes, not in the history. */
	get isChangeListFocused(): boolean {
		return this.stop === 'list';
	}
	get isHistoryFocused(): boolean {
		return this.stop === 'history';
	}
	get pageSize(): number {
		return this.isHistoryFocused ? this.history.pageSize : Math.max(1, this.listRows);
	}
	private get stops(): readonly Stop[] {
		const { kind } = this.repository.state;
		if (kind === 'untrusted') {
			return ['trust'];
		}
		return kind === 'ready' ? ['message', 'commit', ...(this.list.items.length ? (['list'] as const) : []), 'history'] : ['list'];
	}

	private focusStop(stop: Stop): void {
		this.stop = stop;
		this.host.focus();
		this.didChange.fire();
	}
	/** As in VS Code, a command that leads to a section also expands it. */
	focusHistory(): void {
		this.history.open();
		this.focusStop(this.stops.includes('history') ? 'history' : this.stops[0]!);
	}
	/** Without wrapping, so that an arrow at the end of the view does not jump to its start. */
	private focusNeighbour(delta: 1 | -1): void {
		const next = this.stops[this.stops.indexOf(this.stop) + delta];
		if (next) {
			if (next === 'history') {
				this.history.focusFirst();
			}
			this.focusStop(next);
		}
	}

	updateContextKeys(hasFocus: boolean): void {
		const { contextKeys } = this.services,
			focused = hasFocus && this.stop === 'list' ? this.list.focused : undefined;
		contextKeys.createKey<boolean>('scmRepository', false).set(hasFocus && this.stop === 'message');
		contextKeys.createKey<string>('scmResourceGroup', '').set(focused?.group ?? '');
		const row = hasFocus && this.isHistoryFocused ? this.history.focused : undefined;
		contextKeys.createKey<string>('scmHistoryRow', '').set(row?.kind ?? '');
		contextKeys.createKey<boolean>('scmHistoryItemIsCurrent', false).set(row?.kind === 'commit' && row.node.isCurrent);
		const { head, status } = this.repository;
		contextKeys.createKey<boolean>('scmCurrentHistoryItemRefHasRemote', false).set(head?.upstream !== undefined);
		// A merge without conflicts can be committed also when it changed nothing.
		contextKeys.createKey<boolean>('scmCanCommit', false).set(!!status?.changes.length || status?.operation === 'merge');
		contextKeys.createKey<boolean>('scmCanAmend', false).set(status?.commit !== undefined && !status.operation);
		contextKeys.createKey<boolean>('scmCanPush', false).set(status?.branch !== undefined && status.remotes.length > 0);
		for (const [operation, key] of OPERATION_KEYS) {
			contextKeys.createKey<boolean>(key, false).set(head?.operation === operation);
		}
	}
	//#endregion

	handleInput(event: InputEvent): boolean {
		const isButton = this.stop === 'commit' || this.stop === 'trust',
			action = formAction(event, isButton);
		if (action === 'next' || action === 'previous') {
			this.focusStop(this.nextTabStop(action === 'next' ? 1 : -1));
			return true;
		}
		if (action === 'press') {
			this.press(this.stop);
			return true;
		}
		return action !== undefined || this.handleArrow(event, isButton);
	}

	/**
	 * `Tab` from the list of changes leads straight to the message, because this is the fastest way to make a commit. It skips the history
	 * if there is a list of changes; the down arrow leads to it.
	 */
	private nextTabStop(delta: 1 | -1): Stop {
		const { stops } = this,
			tabStops = stops.includes('list') ? stops.filter(stop => stop !== 'history') : stops,
			index = tabStops.indexOf(this.stop);
		return index < 0 && delta < 0 ? tabStops.at(-1)! : tabStops[(index + delta + tabStops.length) % tabStops.length]!;
	}

	/** An arrow leaves the commit message only from the last line. On the list the commands handle the arrows. */
	private handleArrow(event: InputEvent, isButton: boolean): boolean {
		if (event.type !== 'key' || event.ctrl || event.alt || event.shift || event.meta) {
			return false;
		}
		if (event.key === 'down' && (isButton || (this.stop === 'message' && this.input.isOnLastRow))) {
			this.focusNeighbour(1);
			return true;
		}
		if (event.key === 'up' && isButton) {
			this.focusNeighbour(-1);
			return true;
		}
		if (event.key === 'right' && this.stop === 'commit' && this.mainButton.hasMenu) {
			this.openCommitMenu();
			return true;
		}
		return false;
	}

	private press(stop: Stop): void {
		if (stop === 'commit') {
			this.run(this.mainButton.press());
		} else if (stop === 'trust') {
			this.run(this.host.navigate(this.repository.trust()));
		}
	}

	private openCommitMenu(): void {
		this.host.showMenuAt(COMMIT_MENU, { x: BUTTON_X, y: this.commitY + 1 });
	}

	//#region Actions
	/**
	 * As in VS Code: first the commit, and when there are no changes, pushing the branch to the server. The list next to it is there then
	 * too, because right after a commit is when you most easily notice that it needs amending.
	 */
	private get mainButton(): MainButton {
		const { status, activity, isChanging } = this.repository,
			hasChanges = status !== undefined && status.changes.length > 0;
		const commit = (label: string, isDimmed = false, hasMenu = true): MainButton => ({
			label,
			isDimmed,
			hasMenu,
			press: () => this.commit({ scope: 'smart' }),
		});
		if (this.isCommitting && isChanging) {
			return commit('Committing...', false, false);
		}
		if (status?.operation && status.operation !== 'merge') {
			return commit('✓ Continue', false, false);
		}
		if (hasChanges || !status?.remotes.length || status.operation || status.branch === undefined || !status.commit) {
			return commit('✓ Commit', !hasChanges);
		}
		if (activity === 'sync') {
			return { label: `${SYNC_ICON} ${messages.ACTIVITIES.sync}`, isDimmed: true, hasMenu: false, press: () => Promise.resolve() };
		}
		if (!status.upstream) {
			return { label: `${PUBLISH_ICON} Publish Branch`, isDimmed: false, hasMenu: true, press: () => this.host.execute('git.publish') };
		}
		const difference = syncLabel(status);
		return difference
			? { label: `${SYNC_ICON} Sync Changes ${difference}`, isDimmed: false, hasMenu: true, press: () => this.host.execute('git.sync') }
			: commit('✓ Commit', true);
	}

	/** Returns `true` when the commit was made. */
	async commit(options: CommitOptions): Promise<boolean> {
		if (this.isCommitting) {
			return false;
		}
		this.isCommitting = true;
		this.didChange.fire();
		const { value } = this.input;
		try {
			const isDone = await this.actions.commit(options, {
				read: () => this.input.value.trim(),
				require: () => this.requireMessage(),
			});
			// A commit may take long, and in the meantime the user may have started typing the next message.
			if (isDone && this.input.value === value) {
				this.input.value = '';
			}
			return isDone;
		} finally {
			this.isCommitting = false;
			this.didChange.fire();
		}
	}

	/** The message of an undone commit. Does not replace what the user has already typed. */
	restoreMessage(message: string): void {
		if (!this.input.value.trim()) {
			this.input.value = message;
		}
	}

	private requireMessage(): string | undefined {
		const message = this.input.value.trim();
		if (!message) {
			this.problem = messages.NO_MESSAGE;
			this.focusStop('message');
		}
		return message || undefined;
	}

	/** The changes from the selected line. A header means the whole group. */
	get focusedChanges(): readonly GitChange[] {
		const { focused } = this.list;
		return isGroup(focused) ? focused.changes : focused ? [focused] : [];
	}

	/** Shows the changes in the selected file, and collapses or expands a group. */
	async openFocused(moveFocus: boolean): Promise<void> {
		const { focused } = this.list;
		if (isGroup(focused)) {
			this.changeList(() => this.list.setExpanded(focused, !this.list.isExpanded(focused)));
		} else if (focused) {
			await this.actions.openChange(focused, moveFocus);
		}
	}
	/** The space bar: the same as `Enter`, but the focus stays on the list. In the history it also shows the commit menu. */
	toggleOrPreviewFocused(): Promise<void> {
		return this.isHistoryFocused ? this.history.previewFocused() : this.openFocused(false);
	}

	private run(action: Promise<unknown>): void {
		void action.catch(error => this.host.reportError(error));
	}
	//#endregion

	//#region List
	/** An arrow at the end of the list goes to the neighboring part of the view. */
	move(delta: number): void {
		const hasMoved = this.isHistoryFocused ? this.history.moveBy(delta) : this.list.move(delta);
		if (!hasMoved && (delta === 1 || delta === -1)) {
			this.focusNeighbour(delta);
		}
		this.changeList(() => undefined);
	}
	/** Scrolls the list that is under the pointer. */
	scroll(lines: number, y: number): void {
		if (y >= this.historyY) {
			this.history.scroll(lines);
			return;
		}
		this.viewport.scroll(lines);
		this.didChange.fire();
	}
	collapseOrFocusParent(): void {
		if (this.isHistoryFocused) {
			this.history.collapseOrFocusParent();
		} else {
			this.changeList(() => this.list.collapseOrFocusParent());
		}
	}
	async expandOrFocusChild(): Promise<void> {
		if (this.isHistoryFocused) {
			await this.history.expandOrFocusChild();
		} else {
			this.changeList(() => this.list.expandOrFocusChild());
		}
	}
	private changeList(change: () => void): void {
		change();
		this.viewport.follow();
		this.didChange.fire();
	}

	private update(): void {
		const { kind } = this.repository.state;
		if (kind === 'loading' || kind === 'noFolder') {
			// Another folder was opened, and the message concerned the changes in the previous one.
			this.input.value = '';
		}
		this.list.update(this.repository.status?.changes ?? []);
		const { stops } = this;
		if (!stops.includes(this.stop)) {
			this.stop = stops.includes('list') ? 'list' : stops[0]!;
		}
		this.didChange.fire();
	}

	/** As in VS Code: a click shows the changes in a file, and a double click moves the focus there. A group collapses and expands. */
	private itemTarget(item: ChangeItem): MouseTarget {
		return {
			press: ({ button }) => {
				this.list.focus(item);
				this.focusStop('list');
				if (button === 'right') {
					this.host.showMenu(isGroup(item) ? MenuId.SCMResourceGroupContext : MenuId.SCMResourceContext);
				}
			},
			click: ({ clicks }) => this.run(this.host.navigate(this.openFocused(clicks > 1))),
		};
	}
	private rowActions(item: ChangeItem): RowAction[] {
		const changes = isGroup(item) ? item.changes : [item];
		const action = (label: string, run: (targets: readonly GitChange[]) => Promise<void>): RowAction => ({
			label,
			target: {
				press: () => {
					this.list.focus(item);
					this.focusStop('list');
				},
				click: () => this.run(run(changes)),
			},
		});
		const stage = action(STAGE, targets => this.actions.stage(targets));
		if (item.group === 'index') {
			return [action(UNSTAGE, targets => this.actions.unstage(targets))];
		}
		return item.group === 'merge' ? [stage] : [action(DISCARD, targets => this.actions.discard(targets)), stage];
	}
	//#endregion

	//#region Drawing
	render(width: number, rows: number, hasFocus: boolean): RenderedView {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND),
			lines: Row[] = [this.titleRow(width)];
		let cursor: RenderedView['cursor'];
		const { state } = this.repository;
		if (state.kind === 'ready') {
			const input = this.input.render(
				width - 2,
				Math.min(MAX_MESSAGE_ROWS, Math.max(1, rows - 6)),
				hasFocus && this.stop === 'message',
				this.placeholder,
			);
			cursor = input.cursor && { x: 1 + input.cursor.x, y: lines.length + input.cursor.y };
			const margin: Span = { text: ' ', fg: bg, bg };
			lines.push(...input.rows.map(row => [margin, ...row, margin]));
			if (this.problem) {
				lines.push(...this.textRows(this.problem, width, 'errorForeground'));
			}
			const { label, isDimmed, hasMenu } = this.mainButton,
				menuTarget = hasMenu ? { press: () => this.focusStop('commit'), click: () => this.openCommitMenu() } : undefined;
			this.commitY = lines.length;
			cursor = this.pushButton(lines, width, hasFocus, 'commit', { label, isDimmed, menuTarget }) ?? cursor;
			lines.push([]);
			if (state.isIncomplete) {
				lines.push(...this.textRows(messages.tooManyChanges(MAX_GIT_CHANGES), width, 'editorWarning.foreground'));
			}
		} else {
			const { text, color } = describe(state);
			lines.push(...this.textRows(text, width, color));
			if (state.kind === 'untrusted') {
				lines.push([], ...this.textRows(state.root, width, 'sideBar.foreground'), []);
				cursor = this.pushButton(lines, width, hasFocus, 'trust', { label: messages.TRUST, isDimmed: false });
			}
		}
		const available = Math.max(0, rows - lines.length),
			historyRows = state.kind === 'ready' ? this.historyRowsIn(available) : 0;
		this.listRows = available - historyRows;
		this.historyY = rows - historyRows;
		return {
			rows: [
				...lines.map(row => fit(row, width, bg)),
				...this.listLines(width, hasFocus),
				...this.history.render(width, historyRows, hasFocus && this.isHistoryFocused),
			].slice(0, rows),
			cursor,
		};
	}

	/** The history takes the space that the list of changes does not need, but at least half. When collapsed, it leaves only the header. */
	private historyRowsIn(available: number): number {
		const { items } = this.list,
			// An empty line separates the list from the history.
			free = available - (items.length ? items.length + 1 : 0);
		return Math.min(available, this.history.isExpanded ? Math.max(Math.ceil(available / 2), free) : 1);
	}

	/** Returns the cursor position when the button has the focus. */
	private pushButton(
		lines: Row[],
		width: number,
		hasFocus: boolean,
		stop: Stop,
		button: Pick<ButtonState, 'label' | 'isDimmed' | 'menuTarget'>,
	): RenderedView['cursor'] {
		const isFocused = hasFocus && this.stop === stop;
		const { row, cursor } = wideButton(this.services.theme, width, {
			...button,
			hasFocus: isFocused,
			target: { press: () => this.focusStop(stop), click: () => this.press(stop) },
		});
		lines.push(row);
		return isFocused ? { x: cursor, y: lines.length - 1 } : undefined;
	}

	/** The branch is in the title, because in a narrow bar the hint in the message field has no room for it. A click changes it. */
	private titleRow(width: number): Row {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND),
			title = ' SOURCE CONTROL ',
			{ branch } = this;
		const label = branch && ellipsize(`${BRANCH_ICON} ${sanitize(branch)}`, Math.max(0, width - cellWidth(title) - 1));
		return [
			...fit([{ text: title, fg: theme.color('sideBarTitle.foreground'), bg }], width - cellWidth(label ?? '') - 1, bg),
			{
				text: `${label ?? ''} `,
				fg: theme.color('descriptionForeground', BACKGROUND),
				bg,
				target: label ? { click: () => this.run(this.host.execute('git.checkout')) } : undefined,
			},
		];
	}
	private get branch(): string | undefined {
		const { status } = this.repository;
		return status && headLabel(status);
	}
	private get placeholder(): string {
		const key = this.host.keyLabel(ACCEPT_COMMIT);
		return `Message (${key ? `${key} to ` : ''}commit on "${this.branch ?? ''}")`;
	}

	private textRows(text: string, width: number, color: string): Row[] {
		const { theme } = this.services;
		return wrap(sanitize(text), width - 2).map(line => [
			{ text: ` ${line}`, fg: theme.color(color, BACKGROUND), bg: theme.color(BACKGROUND) },
		]);
	}

	private listLines(width: number, hasFocus: boolean): Row[] {
		const { theme } = this.services,
			{ items, focused } = this.list,
			top = this.viewport.update(focused ? items.indexOf(focused) : -1, this.listRows, items.length);
		return Array.from({ length: this.listRows }, (_, y) => {
			const item = items[top + y];
			if (!item) {
				return withTarget(fit([], width, theme.color(BACKGROUND)), this.emptyTarget);
			}
			const isFocused = item === focused;
			const row = changeRow(theme, width, item, {
				isFocused,
				hasListFocus: hasFocus && this.stop === 'list',
				isExpanded: isGroup(item) && this.list.isExpanded(item),
				// On the other lines it would be crowded; VS Code also shows them only under the pointer.
				actions: isFocused || isGroup(item) ? this.rowActions(item) : [],
			});
			return withTarget(row, this.itemTarget(item));
		});
	}
	private readonly emptyTarget: MouseTarget = {
		press: () => this.focusStop(this.stops.includes('list') ? 'list' : this.stops[0]!),
	};
	//#endregion
}

function describe(state: Exclude<RepositoryState, { kind: 'ready' }>): { readonly text: string; readonly color: string } {
	const text = state.kind === 'error' ? state.message : messages.STATES[state.kind];
	return { text, color: state.kind === 'error' ? 'errorForeground' : 'sideBar.foreground' };
}
