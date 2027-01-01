import { MAX_GIT_CHANGES, MAX_GIT_COMMITS } from '../../shared/limits.js';
import type { GitCommit, GitFileChange, GitHistoryScope } from '../../shared/protocol.js';
import { MenuId } from '../../upstream/commands.js';
import { Disposable, Emitter } from '../../upstream/editor.js';
import type { IQuickInputService } from '../../upstream/quickInput.js';
import { fromNow } from '../../upstream/text.js';
import type { MouseTarget } from '../terminal/mouse.js';
import { fit, withTarget, type Row } from '../terminal/screen.js';
import { sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import { ListViewport, type ListView } from '../workbench/list.js';
import { wrap } from '../workbench/views.js';
import { layoutGraph, type GraphNode } from './commitGraph.js';
import { CommitRow, HistoryList, type CommitRange, type HistoryRow, type RangeChanges } from './commitList.js';
import { CommitPages } from './commitPages.js';
import type { GitRepository } from './gitRepository.js';
import { detailWidth, historyRow } from './historyRenderer.js';
import * as messages from './messages.js';
import { pickRef, type RefCommand } from './refPicker.js';
import { BRANCH_ICON } from './statusItems.js';

const BACKGROUND = 'sideBar.background';
/** A longer commit message would push its files off the screen. "Copy Commit Message" copies all of it. */
const MAX_DETAIL_ROWS = 8;
/** Names from VS Code (`HistoryItemRefPicker`). */
const AUTO: RefCommand = { label: 'Auto', description: 'Current history item reference(s)' },
	ALL: RefCommand = { label: 'All', description: 'All history item references' };

export interface HistoryHost {
	readonly quickInput: IQuickInputService;
	/** Moves the focus to this section. */
	focus(): void;
	/** Opens a menu where the mouse button was pressed. */
	showMenu(menu: MenuId): void;
	/** Opens a menu below the selected line. */
	showMenuAtRow(menu: MenuId): void;
	openChange(range: CommitRange, change: GitFileChange, moveFocus: boolean): Promise<void>;
	navigate<T>(action: Promise<T>): Promise<T>;
	run(action: Promise<unknown>): void;
}

/**
 * The "Graph" section below the list of changes: the commit history with a graph of branches. Corresponds to `scmHistoryViewPane.ts` from
 * VS Code. The files of a commit are visible after it is expanded, and a comparison of two commits above the history.
 */
export class HistoryView extends Disposable implements ListView {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	private readonly pages = new CommitPages(
		limit => this.repository.history(this.scope, limit),
		() => this.update(),
	);
	private readonly list = new HistoryList({
		details: node => this.details(node),
		loading: messages.LOADING,
		noChanges: messages.NO_FILE_CHANGES,
		tooManyChanges: messages.tooManyChanges(MAX_GIT_CHANGES),
	});
	private readonly viewport = new ListViewport();
	private scope: GitHistoryScope = 'auto';
	/** The branches and tags for which the history was loaded. */
	private loadedVersion: string | undefined;
	/** The commits for which the graph was made. It is computed only after they change. */
	private laidOut: readonly GitCommit[] | undefined;
	private nodes: readonly GraphNode[] = [];
	private width = 0;
	private visibleRows = 1;

	constructor(
		private readonly theme: Theme,
		private readonly repository: GitRepository,
		private readonly host: HistoryHost,
	) {
		super();
		this._register(repository.onDidChange(() => this.sync()));
	}

	get pageSize(): number {
		return this.visibleRows;
	}
	get isExpanded(): boolean {
		return this.list.isExpanded;
	}
	get focused(): HistoryRow {
		return this.list.focused;
	}
	get focusedCommit(): CommitRow | undefined {
		const { focused } = this.list;
		return focused instanceof CommitRow ? focused : undefined;
	}
	/** The line of the section with the selected item in the last frame. */
	get focusedRow(): number {
		return Math.max(0, Math.min(this.visibleRows - 1, this.list.focusedIndex - this.viewport.firstVisible));
	}

	//#region Loading
	private sync(): void {
		const { status, state } = this.repository;
		if (!status) {
			if (state.kind !== 'error') {
				// Another folder was opened. After an error, usually a temporary one, the history stays.
				this.reset();
			}
		} else if (this.isExpanded && status.refsVersion !== this.loadedVersion) {
			this.loadedVersion = status.refsVersion;
			void this.pages.reload();
		}
	}
	private reset(): void {
		this.scope = 'auto';
		this.loadedVersion = undefined;
		this.pages.clear();
		this.list.setComparison(undefined);
		this.list.clear();
		this.viewport.reset();
		this.update();
	}

	private update(): void {
		const { commits, error, isLoading, isCut, hasMore } = this.pages,
			{ status } = this.repository;
		if (error !== undefined && typeof this.scope === 'object') {
			// The chosen branch no longer exists.
			this.changeScope('auto');
			return;
		}
		if (error !== undefined) {
			// We will try again after the next change in the repository.
			this.loadedVersion = undefined;
		}
		if (status && commits !== this.laidOut) {
			this.laidOut = commits;
			this.nodes = layoutGraph(commits, status);
		}
		const text = error ?? (commits.length ? undefined : isLoading ? messages.LOADING : messages.NO_COMMITS);
		this.list.update(
			status && {
				nodes: this.nodes,
				note:
					text !== undefined
						? { text, isError: error !== undefined }
						: isCut
							? { text: messages.historyIsCut(MAX_GIT_COMMITS), isError: false }
							: undefined,
				hasMore,
			},
		);
		this.didChange.fire();
	}

	/** Asks whose history to show. In VS Code several branches can be chosen at once. */
	async pickScope(): Promise<void> {
		const choice = await pickRef(this.host.quickInput, 'Select the branch or tag to view', this.repository.refs(), [AUTO, ALL]);
		if (choice) {
			this.changeScope(choice.ref ? { type: choice.ref.type, name: choice.ref.name } : choice.command === ALL ? 'all' : 'auto');
		}
	}
	private changeScope(scope: GitHistoryScope): void {
		this.scope = scope;
		this.pages.clear();
		this.viewport.reset();
		this.list.setOpen(true);
		this.list.clear();
		void this.pages.reload();
	}
	private get scopeLabel(): string {
		return this.scope === 'auto' ? AUTO.label : this.scope === 'all' ? ALL.label : this.scope.name;
	}
	//#endregion

	//#region Actions
	/** Shows the files in which two commits differ. */
	async showComparison(range: CommitRange): Promise<void> {
		this.list.setComparison(range);
		this.viewport.follow();
		this.sync();
		this.didChange.fire();
		const row = this.list.focused,
			changes = await this.load(range);
		this.list.setChanges(row, changes);
		this.list.focusFirstChild();
		this.didChange.fire();
	}
	closeComparison(): void {
		this.changeList(() => this.list.setComparison(undefined));
	}

	/** `Enter` or a click: expands a commit, and shows a change in a file next to it. */
	async openFocused(moveFocus: boolean): Promise<void> {
		const { focused } = this.list;
		if (focused.kind === 'change') {
			await this.host.openChange(focused.range, focused.change, moveFocus);
		} else if (focused.kind === 'more') {
			await this.pages.loadMore();
		} else if (this.list.isExpandedRow(focused)) {
			this.collapse(focused);
		} else {
			await this.expand(focused);
		}
	}
	/** The space bar: shows what can be done with a commit, whose history to choose, and a change without moving the focus. */
	async previewFocused(): Promise<void> {
		const { kind } = this.list.focused;
		if (kind === 'commit') {
			this.host.showMenuAtRow(MenuId.SCMHistoryItemContext);
		} else if (kind === 'header') {
			await this.pickScope();
		} else {
			await this.openFocused(false);
		}
	}

	/** Expands the whole section. */
	open(): void {
		if (!this.isExpanded) {
			this.changeList(() => this.list.setOpen(true));
			this.sync();
		}
	}
	private async expand(row: HistoryRow): Promise<void> {
		if (row.kind === 'header') {
			this.open();
		} else if (row.kind === 'commit' || row.kind === 'comparison') {
			this.changeList(() => this.list.expand(row));
			const changes = await this.load(row.range);
			this.list.setChanges(row, changes);
			if (this.list.isExpandedRow(row)) {
				this.viewport.reveal(this.list.focusedIndex, this.list.lastChildIndex(row), this.visibleRows);
			}
			this.didChange.fire();
		}
	}
	private collapse(row: HistoryRow): void {
		this.changeList(() => (row.kind === 'header' ? this.list.setOpen(false) : this.list.collapse(row)));
	}
	private load({ original, modified }: CommitRange): Promise<RangeChanges> {
		return this.repository.compare(original, modified).catch((error): RangeChanges => ({ error: error.message }));
	}
	//#endregion

	//#region List
	/** Selects the first line, because the focus came from above. */
	focusFirst(): void {
		this.changeList(() => this.list.focus(this.list.rows[0]));
	}
	/** Returns `false` when there is nothing above any more. */
	moveBy(delta: number): boolean {
		const hasMoved = this.list.move(delta);
		this.changeList(() => undefined);
		this.loadMoreAtEnd(this.list.focusedIndex);
		return hasMoved;
	}
	move(delta: number): void {
		this.moveBy(delta);
	}
	scroll(lines: number): void {
		this.viewport.scroll(lines);
		this.loadMoreAtEnd(this.viewport.firstVisible + this.visibleRows - 1);
		this.didChange.fire();
	}
	/** Older commits load by themselves when the list reaches its end, as in VS Code. */
	private loadMoreAtEnd(lastVisible: number): void {
		if (lastVisible >= this.list.rows.length - 1) {
			void this.pages.loadMore();
		}
	}
	collapseOrFocusParent(): void {
		const { focused } = this.list;
		if (this.list.isExpandedRow(focused)) {
			this.collapse(focused);
		} else {
			this.changeList(() => this.list.focusParent());
		}
	}
	async expandOrFocusChild(): Promise<void> {
		const { focused } = this.list;
		if (this.list.isExpandedRow(focused)) {
			this.changeList(() => this.list.focusFirstChild());
		} else {
			await this.expand(focused);
		}
	}
	private changeList(change: () => void): void {
		change();
		this.viewport.follow();
		this.didChange.fire();
	}

	/** Replaces the tooltip from VS Code: the identifier, author, age, all branches and tags, and the message. */
	private details(node: GraphNode): string[] {
		const { id, author, date, message } = node.commit,
			width = detailWidth(this.width, node);
		const lines = [
			[messages.shortId(id), author, date === undefined ? '' : fromNow(date, true, true)].filter(Boolean).join(' • '),
			...(node.labels.length ? [`${BRANCH_ICON} ${node.labels.map(({ name }) => name).join(', ')}`] : []),
			...message.trim().split(/\r?\n/),
		].flatMap(line => wrap(sanitize(line), Math.max(1, width)));
		return lines.length > MAX_DETAIL_ROWS ? [...lines.slice(0, MAX_DETAIL_ROWS - 1), '…'] : lines;
	}
	//#endregion

	//#region Drawing
	render(width: number, rows: number, hasFocus: boolean): Row[] {
		if (width !== this.width) {
			this.width = width;
			this.list.refresh();
		}
		this.visibleRows = Math.max(1, rows);
		const { rows: items, focused } = this.list,
			top = this.viewport.update(this.list.focusedIndex, rows, items.length);
		return Array.from({ length: rows }, (_, y) => {
			const row = items[top + y];
			if (!row) {
				return withTarget(fit([], width, this.theme.color(BACKGROUND)), { press: () => this.host.focus() });
			}
			const rendered = historyRow(this.theme, width, row, {
				isFocused: row === focused,
				hasListFocus: hasFocus,
				isExpanded: this.list.isExpandedRow(row),
				isLoading: this.pages.isLoading,
				scope: {
					label: this.scopeLabel,
					target: { press: () => this.host.focus(), click: () => this.host.run(this.pickScope()) },
				},
				menuTarget: { click: () => this.host.showMenu(MenuId.SCMHistoryItemContext) },
				closeTarget: { press: () => this.focusRow(row), click: () => this.closeComparison() },
			});
			return withTarget(rendered, this.rowTarget(row));
		});
	}

	/** A click does the same as `Enter`, but only a double click moves the focus. */
	private rowTarget(row: HistoryRow): MouseTarget {
		return {
			press: ({ button }) => {
				this.focusRow(row);
				if (button === 'right' && row.kind === 'commit') {
					this.host.showMenu(MenuId.SCMHistoryItemContext);
				} else if (button === 'right' && row.kind === 'change') {
					this.host.showMenu(MenuId.SCMHistoryItemChangeContext);
				}
			},
			click: ({ clicks }) => {
				// The second click on a commit would collapse what the first one expanded.
				if (row.kind !== 'note' && (clicks === 1 || row.kind === 'change')) {
					this.host.run(this.host.navigate(this.openFocused(clicks > 1)));
				}
			},
		};
	}
	private focusRow(row: HistoryRow): void {
		this.list.focus(row);
		this.host.focus();
	}
	//#endregion
}
