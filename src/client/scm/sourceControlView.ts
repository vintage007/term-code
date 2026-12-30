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
/** Tyle wierszy opisu commita widać naraz, jak domyślne `scm.inputMaxLineCount` pomniejszone do rozmiaru terminala. */
const MAX_MESSAGE_ROWS = 6;
/** Menu otwarte z klawiatury nie zasłania grafu. */
const MENU_INDENT = 2;
/** Szerokość marginesu po lewej stronie przycisku. */
const BUTTON_X = 1;
/** Od nich zależy, które działanie można przerwać. Nazwy z VS Code, które nie ma odwracania commitów. */
const OPERATION_KEYS: readonly (readonly [operation: GitOperation, key: string])[] = [
	['merge', 'gitMergeInProgress'],
	['rebase', 'gitRebaseInProgress'],
	['cherryPick', 'gitCherryPickInProgress'],
	['revert', 'gitRevertInProgress'],
];
const STAGE = '+',
	UNSTAGE = '-',
	DISCARD = '↶';

/** Miejsce, na którym może być fokus. */
type Stop = 'message' | 'commit' | 'list' | 'history' | 'trust';

export interface SourceControlHost {
	readonly quickInput: IQuickInputService;
	/** Pokazuje ten widok i przenosi do niego fokus. */
	focus(): void;
	/** Otwiera menu w miejscu, w którym naciśnięto prawy przycisk myszy. */
	showMenu(menu: MenuId): void;
	/** Otwiera menu w podanym miejscu tego widoku. */
	showMenuAt(menu: MenuId, origin: Point): void;
	/** Następne zdarzenia czekają na wynik, bo dotyczą już otwartego pliku. */
	navigate<T>(action: Promise<T>): Promise<T>;
	reportError(error: Error): void;
	execute(command: string): Promise<void>;
	/** Skrót polecenia, tak jak pokazują go listy. */
	keyLabel(command: string): string;
}

/** Przycisk nad listą zmian. */
interface MainButton {
	readonly label: string;
	/** Naciśnięcie teraz nic nie da. */
	readonly isDimmed: boolean;
	/** Obok jest lista innych rodzajów commita. */
	readonly hasMenu: boolean;
	readonly press: () => Promise<unknown>;
}

export const ACCEPT_COMMIT = 'scm.acceptInput';

/**
 * Widok „Source Control” na pasku bocznym: opis commita, lista zmian i pod nią historia. Odpowiada `scmViewPane.ts` z VS
 * Code z jednym repozytorium i listą plików.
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
	/** Wiersz widoku, od którego zaczyna się historia. */
	private historyY = 0;
	/** Wiersz widoku z przyciskiem „Commit”. */
	private commitY = 0;
	private isCommitting = false;
	/** Czego brakuje do commita. */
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

	//#region Fokus
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.stop === 'message' ? this.input.editor : undefined;
	}
	get isListFocused(): boolean {
		return this.stop === 'list' || this.stop === 'history';
	}
	/** Fokus jest na liście zmian, a nie w historii. */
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
	focusHistory(): void {
		this.focusStop(this.stops.includes('history') ? 'history' : this.stops[0]!);
	}
	/** Bez zawijania, żeby strzałka na końcu widoku nie przeskakiwała na jego początek. */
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
		// Scalanie bez konfliktów można zatwierdzić także wtedy, gdy nic nie zmieniło.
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
	 * `Tab` z listy zmian prowadzi od razu do opisu, bo tak najszybciej robi się commit. Historię omija, o ile jest lista
	 * zmian; prowadzi do niej strzałka w dół.
	 */
	private nextTabStop(delta: 1 | -1): Stop {
		const { stops } = this,
			tabStops = stops.includes('list') ? stops.filter(stop => stop !== 'history') : stops,
			index = tabStops.indexOf(this.stop);
		return index < 0 && delta < 0 ? tabStops.at(-1)! : tabStops[(index + delta + tabStops.length) % tabStops.length]!;
	}

	/** Z opisu commita strzałka wychodzi dopiero z ostatniego wiersza. Na liście strzałki obsługują polecenia. */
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

	//#region Działania
	/**
	 * Jak w VS Code: najpierw commit, a gdy nie ma zmian, wysłanie gałęzi na serwer. Lista obok jest też wtedy, bo zaraz po
	 * commicie najłatwiej zauważyć, że trzeba go poprawić.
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

	/** Zwraca `true`, gdy commit powstał. */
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
			// Commit może trwać długo, a w tym czasie użytkownik mógł zacząć pisać następny opis.
			if (isDone && this.input.value === value) {
				this.input.value = '';
			}
			return isDone;
		} finally {
			this.isCommitting = false;
			this.didChange.fire();
		}
	}

	/** Opis cofniętego commita. Nie zastępuje tego, co użytkownik już wpisał. */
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

	/** Zmiany z wybranego wiersza. Nagłówek oznacza całą grupę. */
	get focusedChanges(): readonly GitChange[] {
		const { focused } = this.list;
		return isGroup(focused) ? focused.changes : focused ? [focused] : [];
	}

	/** Pokazuje zmiany w wybranym pliku, a grupę zwija lub rozwija. */
	async openFocused(moveFocus: boolean): Promise<void> {
		const { focused } = this.list;
		if (isGroup(focused)) {
			this.changeList(() => this.list.setExpanded(focused, !this.list.isExpanded(focused)));
		} else if (focused) {
			await this.actions.openChange(focused, moveFocus);
		}
	}
	/** Spacja: to samo co `Enter`, ale fokus zostaje na liście. W historii pokazuje też menu commita. */
	toggleOrPreviewFocused(): Promise<void> {
		return this.isHistoryFocused ? this.history.previewFocused() : this.openFocused(false);
	}

	private run(action: Promise<unknown>): void {
		void action.catch(error => this.host.reportError(error));
	}
	//#endregion

	//#region Lista
	/** Strzałka na końcu listy przechodzi do sąsiedniej części widoku. */
	move(delta: number): void {
		const hasMoved = this.isHistoryFocused ? this.history.moveBy(delta) : this.list.move(delta);
		if (!hasMoved && (delta === 1 || delta === -1)) {
			this.focusNeighbour(delta);
		}
		this.changeList(() => undefined);
	}
	/** Przewija tę listę, nad którą jest wskaźnik. */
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
			// Otwarto inny katalog, a opis dotyczył zmian w poprzednim.
			this.input.value = '';
		}
		this.list.update(this.repository.status?.changes ?? []);
		const { stops } = this;
		if (!stops.includes(this.stop)) {
			this.stop = stops.includes('list') ? 'list' : stops[0]!;
		}
		this.didChange.fire();
	}

	/** Jak w VS Code: kliknięcie pokazuje zmiany w pliku, a podwójne przenosi tam fokus. Grupa zwija się i rozwija. */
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

	//#region Rysowanie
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

	/** Historia bierze miejsce, którego nie potrzebuje lista zmian, ale co najmniej połowę. Zwinięta zostawia sam nagłówek. */
	private historyRowsIn(available: number): number {
		const { items } = this.list,
			// Pusty wiersz oddziela listę od historii.
			free = available - (items.length ? items.length + 1 : 0);
		return Math.min(available, this.history.isExpanded ? Math.max(Math.ceil(available / 2), free) : 1);
	}

	/** Zwraca położenie kursora, gdy przycisk ma fokus. */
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

	/** Gałąź jest w tytule, bo podpowiedź w polu opisu w wąskim pasku się na nią nie mieści. Kliknięcie ją zmienia. */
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
				// Na pozostałych wierszach byłoby gęsto; VS Code też pokazuje je dopiero pod wskaźnikiem.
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
