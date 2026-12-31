import { MAX_GIT_COMMITS } from '../../shared/limits.js';
import type { GitFileChange, GitFileCommit } from '../../shared/protocol.js';
import { MenuId } from '../../upstream/commands.js';
import { Disposable, Emitter, type URI } from '../../upstream/editor.js';
import { fromNow } from '../../upstream/text.js';
import { nameOf as fileName } from '../editor/document.js';
import type { MouseTarget } from '../terminal/mouse.js';
import { fit, rowWidth, withTarget, type Row, type Span } from '../terminal/screen.js';
import { ellipsize, sanitize } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import { ListViewport, type ListView } from '../workbench/list.js';
import { RowList } from '../workbench/rowList.js';
import { rangeOf, type CommitRange } from './commitList.js';
import { CommitPages } from './commitPages.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';
import { COLLAPSED, EXPANDED, rowBackground } from './renderer.js';

const BACKGROUND = 'sideBar.background';
const COMMIT = '●';

/** A commit that changed the file. A class, because a menu command recognizes by it what it concerns. */
export class TimelineCommit {
	readonly kind = 'commit';
	constructor(readonly commit: GitFileCommit) {}
}
type TimelineRow =
	| { readonly kind: 'header' }
	| TimelineCommit
	| { readonly kind: 'note'; readonly text: string; readonly isError: boolean }
	| { readonly kind: 'more' };

export interface TimelineHost {
	/** Moves the focus to this section. */
	focus(): void;
	/** Opens a menu where the mouse button was pressed. */
	showMenu(menu: MenuId): void;
	openChange(range: CommitRange, change: GitFileChange, moveFocus: boolean): Promise<void>;
	navigate<T>(action: Promise<T>): Promise<T>;
	run(action: Promise<unknown>): void;
}

/**
 * The "Timeline" section below the file tree: the commits that changed a file. Corresponds to `timelinePane.ts` from VS Code and is also
 * collapsed at the start. Until the user expands it, it asks the server for nothing.
 */
export class TimelineView extends Disposable implements ListView {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	private readonly pages = new CommitPages<GitFileCommit>(
		limit => this.repository.fileHistory(this.path!, limit),
		() => this.update(),
	);
	private readonly list = new RowList<TimelineRow>([{ kind: 'header' }], {
		keyOf: row => (row.kind === 'commit' ? row.commit.id : row.kind),
		canFocus: ({ kind }) => kind !== 'note',
		isDefault: ({ kind }) => kind === 'commit',
	});
	private readonly viewport = new ListViewport();
	private file: URI | undefined;
	/** The path in the repository. A file from outside it has none. */
	private path: string | undefined;
	private isOpen = false;
	/** The file and commit for which the history was loaded. */
	private loadedKey: string | undefined;
	private visibleRows = 1;

	constructor(
		private readonly theme: Theme,
		private readonly repository: GitRepository,
		private readonly host: TimelineHost,
	) {
		super();
		this._register(repository.onDidChange(() => this.sync()));
	}

	/** Without a trusted repository the section is not visible. */
	get isAvailable(): boolean {
		return this.repository.head !== undefined;
	}
	get isExpanded(): boolean {
		return this.isOpen;
	}
	get pageSize(): number {
		return this.visibleRows;
	}
	get focusedCommit(): TimelineCommit | undefined {
		const { focused } = this.list;
		return focused.kind === 'commit' ? focused : undefined;
	}

	/** Shows the history of this file. */
	setFile(file: URI | undefined): void {
		if (file?.toString() !== this.file?.toString()) {
			this.file = file;
			this.sync();
			this.didChange.fire();
		}
	}
	setOpen(isOpen: boolean): void {
		this.isOpen = isOpen;
		this.sync();
		this.update();
	}
	/** Expands the section and selects the newest commit, also one that is still to be loaded. */
	open(): void {
		this.setOpen(true);
		this.list.forgetFocus();
		this.didMove();
	}

	private sync(): void {
		const { head } = this.repository,
			root = head && `${head.root.replace(/\/$/, '')}/`;
		this.path = root !== undefined && this.file?.path.startsWith(root) ? this.file.path.slice(root.length) : undefined;
		if (!this.isOpen) {
			return;
		}
		const key = this.path === undefined ? undefined : `${head?.commit}:${this.path}`,
			isSameFile = this.path !== undefined && this.loadedKey?.endsWith(`:${this.path}`);
		if (key === this.loadedKey) {
			return;
		}
		this.loadedKey = key;
		if (!isSameFile) {
			const wasOnHeader = this.list.focused.kind === 'header';
			this.pages.clear();
			this.viewport.reset();
			this.update();
			if (!wasOnHeader) {
				this.list.forgetFocus();
			}
		}
		if (key !== undefined) {
			void this.pages.reload();
		}
	}

	private update(): void {
		const { commits, error, hasMore } = this.pages,
			note = this.note;
		if (error !== undefined) {
			// We will try again after the next change in the repository.
			this.loadedKey = undefined;
		}
		this.list.replace([
			{ kind: 'header' },
			...(this.isOpen
				? [...commits.map(commit => new TimelineCommit(commit)), ...(note ? [note] : []), ...(hasMore ? [{ kind: 'more' } as const] : [])]
				: []),
		]);
		this.didChange.fire();
	}
	private get note(): (TimelineRow & { kind: 'note' }) | undefined {
		const { commits, error, isLoading, isCut } = this.pages;
		if (error !== undefined) {
			return { kind: 'note', text: error, isError: true };
		}
		const text =
			this.path === undefined
				? messages.NO_TIMELINE
				: isCut
					? messages.historyIsCut(MAX_GIT_COMMITS)
					: commits.length
						? undefined
						: isLoading
							? messages.LOADING
							: messages.EMPTY_TIMELINE;
		return text === undefined ? undefined : { kind: 'note', text, isError: false };
	}

	//#region List
	/** Selects the header, because the focus came from above. */
	focusFirst(): void {
		this.list.focus(this.list.rows[0]);
		this.didMove();
	}
	/** Selects the newest commit, if the list is already loaded. */
	focusNewest(): void {
		this.list.focus(this.list.rows.find(({ kind }) => kind === 'commit'));
		this.didMove();
	}
	/** Returns `false` when there is nothing further in this direction. */
	moveBy(delta: number): boolean {
		const hasMoved = this.list.move(delta);
		this.didMove();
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
	private loadMoreAtEnd(lastVisible: number): void {
		if (lastVisible >= this.list.rows.length - 1) {
			void this.pages.loadMore();
		}
	}
	private didMove(): void {
		this.viewport.follow();
		this.didChange.fire();
	}
	collapseOrFocusParent(): void {
		if (this.list.focused.kind === 'header') {
			this.setOpen(false);
		} else {
			this.focusFirst();
		}
	}
	expandOrFocusChild(): void {
		if (this.list.focused.kind !== 'header') {
			return;
		}
		if (this.isOpen) {
			this.focusNewest();
		} else {
			this.setOpen(true);
		}
	}

	/** Shows what the commit changed in the file. The header collapses and expands the section. */
	async openFocused(moveFocus: boolean): Promise<void> {
		const { focused } = this.list;
		if (focused.kind === 'header') {
			this.setOpen(!this.isOpen);
		} else if (focused.kind === 'more') {
			await this.pages.loadMore();
		} else if (focused.kind === 'commit') {
			await this.openCommit(focused.commit, moveFocus);
		}
	}
	private async openCommit(commit: GitFileCommit, moveFocus: boolean): Promise<void> {
		const range = rangeOf(commit),
			{ changes } = await this.repository.compare(range.original, range.modified);
		// The comparison also knows whether the commit created the file and what the file was called before.
		const change = changes.find(({ path }) => path === commit.path) ?? { type: 'modified', path: commit.path, originalPath: undefined };
		await this.host.openChange(range, change, moveFocus);
	}
	//#endregion

	//#region Drawing
	render(width: number, rows: number, hasFocus: boolean): Row[] {
		this.visibleRows = Math.max(1, rows);
		const { rows: items, focused, focusedIndex } = this.list,
			top = this.viewport.update(focusedIndex, rows, items.length);
		return Array.from({ length: rows }, (_, y) => {
			const row = items[top + y];
			if (!row) {
				return withTarget(fit([], width, this.theme.color(BACKGROUND)), { press: () => this.host.focus() });
			}
			return withTarget(this.renderRow(row, width, row === focused && hasFocus), this.rowTarget(row));
		});
	}
	private renderRow(row: TimelineRow, width: number, isFocused: boolean): Row {
		const { theme } = this,
			bg = rowBackground(theme, { isFocused, hasListFocus: true }),
			description = theme.color('descriptionForeground', BACKGROUND);
		const span = (text: string, style: Partial<Span> = {}): Span => ({ text, fg: theme.color('sideBar.foreground'), bg, ...style });
		const line = (left: Row, right: Row = []): Row => {
			const available = Math.max(0, width - rowWidth(right));
			return [...fit(left, available, bg), ...right].map(part => ({ ...part, selected: isFocused }));
		};
		switch (row.kind) {
			case 'header': {
				const title = ` ${this.isOpen ? EXPANDED : COLLAPSED} TIMELINE `,
					style = { fg: theme.color('sideBarSectionHeader.foreground', BACKGROUND), bold: true };
				const name = this.file ? ellipsize(sanitize(fileName(this.file)), width - title.length - 1) : '';
				return line([span(title, style), span(name, { fg: description })]);
			}
			case 'commit': {
				const { date, message } = row.commit,
					age = [span(` ${date === undefined ? '' : fromNow(date)} `, { fg: description })],
					mark = ` ${COMMIT} `;
				const subject = ellipsize(sanitize(messages.subjectOf(message)), width - rowWidth(age) - mark.length);
				return line([span(mark, { fg: description }), span(subject)], age);
			}
			case 'note':
				return line([
					span(ellipsize(`   ${sanitize(row.text)}`, width), {
						fg: row.isError ? theme.color('errorForeground', BACKGROUND) : description,
					}),
				]);
			case 'more':
				return line([span(`   ${this.pages.isLoading ? messages.LOADING : messages.LOAD_MORE}`, { fg: description })]);
		}
	}
	/** A click shows the change, and a double click moves the focus to it. */
	private rowTarget(row: TimelineRow): MouseTarget {
		return {
			press: ({ button }) => {
				this.list.focus(row);
				this.host.focus();
				if (button === 'right' && row.kind === 'commit') {
					this.host.showMenu(MenuId.TimelineItemContext);
				}
			},
			click: ({ clicks }) => {
				if (row.kind === 'commit' || (row.kind !== 'note' && clicks === 1)) {
					this.host.run(this.host.navigate(this.openFocused(clicks > 1)));
				}
			},
		};
	}
	//#endregion
}
