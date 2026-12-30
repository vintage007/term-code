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
/** Dłuższy opis commita odsunąłby jego pliki poza ekran. Cały kopiuje „Copy Commit Message”. */
const MAX_DETAIL_ROWS = 8;
/** Nazwy z VS Code (`HistoryItemRefPicker`). */
const AUTO: RefCommand = { label: 'Auto', description: 'Current history item reference(s)' },
	ALL: RefCommand = { label: 'All', description: 'All history item references' };

export interface HistoryHost {
	readonly quickInput: IQuickInputService;
	/** Przenosi fokus na tę sekcję. */
	focus(): void;
	/** Otwiera menu tam, gdzie naciśnięto przycisk myszy. */
	showMenu(menu: MenuId): void;
	/** Otwiera menu pod wybranym wierszem. */
	showMenuAtRow(menu: MenuId): void;
	openChange(range: CommitRange, change: GitFileChange, moveFocus: boolean): Promise<void>;
	navigate<T>(action: Promise<T>): Promise<T>;
	run(action: Promise<unknown>): void;
}

/**
 * Sekcja „Graph” pod listą zmian: historia commitów z grafem gałęzi. Odpowiada `scmHistoryViewPane.ts` z VS Code. Pliki
 * commita widać po jego rozwinięciu, a porównanie dwóch commitów nad historią.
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
	/** Gałęzie i tagi, dla których wczytano historię. */
	private loadedVersion: string | undefined;
	/** Commity, dla których powstał graf. Liczy się go tylko po ich zmianie. */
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
	/** Wiersz sekcji, w którym jest wybrana pozycja w ostatniej klatce. */
	get focusedRow(): number {
		return Math.max(0, Math.min(this.visibleRows - 1, this.list.focusedIndex - this.viewport.firstVisible));
	}

	//#region Wczytywanie
	private sync(): void {
		const { status, state } = this.repository;
		if (!status) {
			if (state.kind !== 'error') {
				// Otwarto inny katalog. Po błędzie, zwykle chwilowym, historia zostaje.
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
			// Wybranej gałęzi już nie ma.
			this.changeScope('auto');
			return;
		}
		if (error !== undefined) {
			// Przy następnej zmianie w repozytorium spróbujemy jeszcze raz.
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

	/** Pyta, czyją historię pokazać. W VS Code można wybrać kilka gałęzi naraz. */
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

	//#region Działania
	/** Pokazuje pliki, którymi różnią się dwa commity. */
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

	/** `Enter` albo kliknięcie: rozwija commit, a zmianę w pliku pokazuje obok. */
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
	/** Spacja: pokazuje, co można zrobić z commitem, czyją historię wybrać, a zmianę bez przenoszenia fokusu. */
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

	private async expand(row: HistoryRow): Promise<void> {
		if (row.kind === 'header') {
			this.changeList(() => this.list.setOpen(true));
			this.sync();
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

	//#region Lista
	/** Wybiera pierwszy wiersz, bo fokus przyszedł z góry. */
	focusFirst(): void {
		this.changeList(() => this.list.focus(this.list.rows[0]));
	}
	/** Zwraca `false`, gdy wyżej nie ma już nic. */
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
	/** Starsze commity wczytują się same, gdy lista dojdzie do końca, jak w VS Code. */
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

	/** Zastępuje dymek z VS Code: identyfikator, autor, wiek, wszystkie gałęzie i tagi oraz opis. */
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

	//#region Rysowanie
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

	/** Kliknięcie robi to samo co `Enter`, ale fokus przenosi dopiero podwójne. */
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
				// Drugie kliknięcie w commit zwinęłoby to, co rozwinęło pierwsze.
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
