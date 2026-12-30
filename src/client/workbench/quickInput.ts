import { TextInput } from '../editor/textInput.js';
import type { EditorServices } from '../editor/services.js';
import type { Row } from '../terminal/screen.js';
import { ListViewport } from './list.js';
import { Disposable, Emitter, Event, MutableDisposable } from '../../upstream/editor.js';
import {
	ItemActivation,
	matchesFuzzy,
	NO_KEY_MODS,
	QuickAccessController,
	QuickInputHideReason,
	QuickInputType,
	QuickPickFocus,
	type IPickOptions,
	type IQuickInputHideEvent,
	type IQuickInputService,
	type IQuickPickDidAcceptEvent,
	type IQuickPickItem,
	type IQuickPickSeparator,
	type IQuickPickWillAcceptEvent,
	type QuickPickInput,
} from '../../upstream/quickInput.js';
import { setInsertTextHandler } from '../../upstream/fileDialog.js';
import * as views from './views.js';

const MAX_WIDTH = 80,
	MAX_LIST_ROWS = 20;
/** How many lines of the window stay visible below the longest list. */
const ROWS_LEFT_BELOW = 3;
/** List keys do not wait longer for results, so that a hung disk does not block the program. */
const RESULTS_WAIT_MS = 1_000;
/** No item is selected. */
const NO_ITEM = -1;

/** A selection list with a text field. Corresponds to `QuickPick` and `InputBox` from VS Code; it has the fields that its code uses. */
class TerminalQuickPick extends Disposable {
	placeholder: string | undefined;
	contextKey: string | undefined;
	title: string | undefined;
	/** A window with buttons: Enter without a selected item presses the first one, and Escape the second. */
	ok = false;
	okLabel: string | undefined;
	customLabel: string | undefined;
	/** Dots are shown instead of the typed characters. */
	password = false;
	/** Going to another place of the window does not close the list. */
	ignoreFocusOut = false;
	itemActivation = ItemActivation.FIRST;
	selectedItems: readonly IQuickPickItem[] = [];
	readonly viewport = new ListViewport();
	readonly keyMods = NO_KEY_MODS;

	private currentValue = '';
	private selection: readonly [number, number] | undefined;
	private allItems: readonly QuickPickInput[] = [];
	private activeIndex = 0;
	private isBusy = false;
	private currentMessage: string | undefined;

	private readonly didChangeValue = this._register(new Emitter<string>());
	private readonly willAccept = this._register(new Emitter<IQuickPickWillAcceptEvent>());
	private readonly didAccept = this._register(new Emitter<IQuickPickDidAcceptEvent>());
	private readonly didChangeActive = this._register(new Emitter<IQuickPickItem[]>());
	private readonly didSettle = this._register(new Emitter<void>());
	/** Work in progress by the `onDidChangeValue` listeners, e.g. reading a folder after the path changed. */
	private readonly reactions = new Set<Promise<unknown>>();
	private readonly didHideEmitter = this._register(new Emitter<IQuickInputHideEvent>());
	private readonly didDispose = this._register(new Emitter<void>());
	readonly onDidChangeValue: Event<string> = (listener, thisArgument, disposables) =>
		this.didChangeValue.event(value => this.trackReaction(listener.call(thisArgument, value)), undefined, disposables);
	readonly onWillAccept = this.willAccept.event;
	readonly onDidAccept = this.didAccept.event;
	readonly onDidChangeActive = this.didChangeActive.event;
	readonly onDidSettle = this.didSettle.event;
	readonly onDidHide = this.didHideEmitter.event;
	readonly onDispose = this.didDispose.event;
	/** The window does not draw buttons next to items and in the header. */
	readonly onDidTriggerItemButton = Event.None;
	readonly onDidTriggerSeparatorButton = Event.None;
	readonly onDidTriggerButton = Event.None;
	readonly onDidCustom = Event.None;

	constructor(
		readonly type: QuickInputType,
		private readonly quickInput: QuickInput,
	) {
		super();
	}

	override dispose(): void {
		this.hide(QuickInputHideReason.Other);
		this.didDispose.fire();
		super.dispose();
	}

	get value(): string {
		return this.currentValue;
	}
	set value(value: string) {
		if (value !== this.currentValue) {
			this.currentValue = value;
			this.quickInput.update(this);
			this.didChangeValue.fire(value);
		}
	}

	get valueSelection(): readonly [number, number] | undefined {
		return this.quickInput.selectionOf(this) ?? this.selection;
	}
	set valueSelection(selection: readonly [number, number] | undefined) {
		this.selection = selection;
		this.quickInput.select(this, selection);
	}

	get items(): readonly QuickPickInput[] {
		return this.allItems;
	}
	set items(items: readonly QuickPickInput[]) {
		if (items === this.allItems) {
			// The file picker sets the same items after a question that covered them. The selection should stay.
			return;
		}
		this.allItems = items;
		const last = this.choices.length - 1;
		this.viewport.reset();
		this.activate(this.initialIndex(last));
		this.itemActivation = ItemActivation.FIRST;
	}
	private initialIndex(last: number): number {
		switch (this.itemActivation) {
			case ItemActivation.NONE:
				return NO_ITEM;
			case ItemActivation.SECOND:
				return Math.min(1, last);
			case ItemActivation.LAST:
				return last;
			default:
				return 0;
		}
	}

	/** The items to choose from, each with the name of the group it starts. */
	get choices(): readonly views.QuickPickRow[] {
		let group: string | undefined;
		return this.allItems.flatMap(item => {
			if (item.type === 'separator') {
				group = item.label;
				return [];
			}
			const row = { item, group };
			group = undefined;
			return [row];
		});
	}

	get activeItems(): readonly IQuickPickItem[] {
		const active = this.choices[this.activeIndex];
		return active ? [active.item] : [];
	}
	set activeItems([item]: readonly IQuickPickItem[]) {
		this.activate(
			item
				? Math.max(
						0,
						this.choices.findIndex(choice => choice.item === item),
					)
				: NO_ITEM,
		);
	}

	get validationMessage(): string | undefined {
		return this.currentMessage;
	}
	set validationMessage(message: string | undefined) {
		this.currentMessage = message;
		this.quickInput.update(this);
	}

	get busy(): boolean {
		return this.isBusy;
	}
	set busy(busy: boolean) {
		this.isBusy = busy;
		this.checkSettled();
		this.quickInput.update(this);
	}

	/** The items and the selection already match the typed text. */
	get isSettled(): boolean {
		return !this.isBusy && !this.reactions.size;
	}
	private checkSettled(): void {
		if (this.isSettled) {
			this.didSettle.fire();
		}
	}
	private trackReaction(reaction: unknown): void {
		if (reaction instanceof Promise) {
			this.reactions.add(reaction);
			const finish = (): void => {
				this.reactions.delete(reaction);
				this.checkSettled();
			};
			reaction.then(finish, finish);
		}
	}

	focus(focus: QuickPickFocus, pageSize = 1): void {
		const count = this.choices.length,
			last = count - 1;
		if (!count) {
			return;
		}
		switch (focus) {
			case QuickPickFocus.First:
				return this.activate(0);
			case QuickPickFocus.Last:
				return this.activate(last);
			case QuickPickFocus.Next:
				return this.activate((this.activeIndex + 1) % count);
			case QuickPickFocus.Previous:
				return this.activate(this.activeIndex > 0 ? this.activeIndex - 1 : last);
			case QuickPickFocus.NextPage:
				return this.activate(Math.min(last, this.activeIndex + pageSize));
			case QuickPickFocus.PreviousPage:
				return this.activate(Math.max(0, this.activeIndex - pageSize));
			default:
				throw new Error(`Unsupported move on the list: ${focus}`);
		}
	}

	accept(): void {
		this.selectedItems = this.activeItems;
		let isVetoed = false as boolean;
		this.willAccept.fire({ veto: () => (isVetoed = true) });
		if (!isVetoed) {
			this.didAccept.fire({ inBackground: false });
		}
	}

	inputHasFocus(): boolean {
		return this.quickInput.isShown(this);
	}

	show(): void {
		this.quickInput.show(this);
	}
	hide(reason = QuickInputHideReason.Other): void {
		this.quickInput.hide(this, reason);
	}
	/** Called by `QuickInput` when the list has disappeared from the screen. */
	notifyHidden(reason: QuickInputHideReason): void {
		this.didHideEmitter.fire({ reason });
	}

	private activate(index: number): void {
		this.activeIndex = index;
		this.viewport.follow();
		this.didChangeActive.fire([...this.activeItems]);
		this.quickInput.update(this);
	}
}

/** A selection list above the window: the command palette, quick open and questions from editor commands. One is visible at a time. */
export class QuickInput extends Disposable {
	readonly service: IQuickInputService;
	readonly quickAccess: QuickAccessController;
	private readonly plainInput: TextInput;
	/**
	 * A separate field for the time of a password question: it goes away with the question, and with the field the history of changes from
	 * which the password could be recovered.
	 */
	private readonly passwordInput = this._register(new MutableDisposable<TextInput>());
	private current: TerminalQuickPick | undefined;
	private readonly contextKeys = new Set<string>();
	private listRows = 1;
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly didShow = this._register(new Emitter<void>());
	private readonly didClickItem = this._register(new Emitter<IQuickPickItem>());
	readonly onDidClickItem = this.didClickItem.event;

	constructor(private readonly services: EditorServices) {
		super();
		this.plainInput = this._register(this.createInput(false));
		setInsertTextHandler(text => this.input.replaceSelection(text));
		this.service = {
			createQuickPick: () => new TerminalQuickPick(QuickInputType.QuickPick, this),
			createInputBox: () => new TerminalQuickPick(QuickInputType.InputBox, this),
			pick: (items: Parameters<QuickInput['pick']>[0], options?: IPickOptions<IQuickPickItem>) => this.pick(items, options),
		} as unknown as IQuickInputService;
		this.quickAccess = this._register(new QuickAccessController(this.service, services.instantiation, services.contextKeys));
	}

	private get input(): TextInput {
		return this.passwordInput.value ?? this.plainInput;
	}
	private createInput(isPassword: boolean): TextInput {
		const input = new TextInput(this.services, '', { isPassword });
		input.onDidChange(value => {
			if (this.current) {
				this.current.value = value;
			}
		});
		input.editor.onDidChange(() => this.didChange.fire());
		return input;
	}

	get isVisible(): boolean {
		return this.current !== undefined;
	}
	get focusedInput(): TextInput['editor'] | undefined {
		return this.current && this.input.editor;
	}

	/** Moves the selection. Waits for the results for the typed text, so that the key does not concern the previous ones. */
	async focus(focus: QuickPickFocus): Promise<void> {
		(await this.whenResultsReady())?.focus(focus, this.listRows);
	}
	async accept(): Promise<void> {
		const pick = await this.whenResultsReady();
		if (pick) {
			await this.acceptIn(pick);
		}
	}
	/** Accepts the clicked item. New results may have just removed it from the list. */
	async acceptItem(item: IQuickPickItem): Promise<void> {
		const { current } = this;
		if (current?.choices.some(choice => choice.item === item)) {
			current.activeItems = [item];
			await this.acceptIn(current);
		}
	}
	private async acceptIn(pick: TerminalQuickPick): Promise<void> {
		pick.accept();
		if (pick.ok) {
			// The window checks the path on the server.
			await this.whenIdle(pick);
		}
		// The next key concerns only what follows from the choice, e.g. another question.
		await new Promise(resolve => setImmediate(resolve));
	}
	scroll(lines: number): void {
		this.current?.viewport.scroll(lines);
		this.didChange.fire();
	}
	/** Finishes when the next list is on the screen and has results. */
	async whenNextReady(): Promise<void> {
		await Event.toPromise(this.didShow.event);
		await this.whenResultsReady();
	}
	cancel(reason = QuickInputHideReason.Gesture): void {
		if (reason !== QuickInputHideReason.Blur || !this.current?.ignoreFocusOut) {
			this.current?.hide(reason);
		}
	}

	updateContextKeys(): void {
		const { contextKeys } = this.services;
		for (const key of ['inQuickInput', 'inQuickOpen']) {
			contextKeys.createKey<boolean>(key, false).set(this.isVisible);
		}
		for (const key of this.contextKeys) {
			contextKeys.createKey<boolean>(key, false).set(this.current?.contextKey === key);
		}
	}

	render(columns: number, rows: number): { x: number; rows: Row[]; cursor: { x: number; y: number } | undefined } | undefined {
		const { current } = this;
		if (!current) {
			return undefined;
		}
		const width = Math.min(MAX_WIDTH, columns - 2),
			input = this.input.render(width - views.QUICK_PICK_INPUT_X * 2, true, current.placeholder ?? '');
		const { choices, validationMessage, title } = current,
			titleRows = title ? views.quickPickTitle(this.services.theme, width, title) : [],
			buttons = current.ok ? buttonHint(current) : undefined;
		const otherRows = views.QUICK_PICK_FRAME_ROWS + titleRows.length + (buttons ? 1 : 0) + (validationMessage ? 1 : 0);
		this.listRows = Math.max(1, Math.min(MAX_LIST_ROWS, rows - otherRows - ROWS_LEFT_BELOW, choices.length));
		const active = choices.findIndex(({ item }) => item === current.activeItems[0]);
		const top = current.viewport.update(active, this.listRows, choices.length);
		return {
			x: Math.floor((columns - width) / 2),
			rows: views.quickPick(this.services.theme, width, {
				title: titleRows,
				input: input.row,
				buttons,
				message: validationMessage,
				rows: choices.slice(top, top + this.listRows),
				activeItem: current.activeItems[0],
				isLoading: current.busy && !choices.length,
				target: item => ({ click: () => this.didClickItem.fire(item) }),
			}),
			cursor: input.cursor === undefined ? undefined : { x: views.QUICK_PICK_INPUT_X + input.cursor, y: 1 + titleRows.length },
		};
	}

	//#region Called by `TerminalQuickPick`
	show(pick: TerminalQuickPick): void {
		const previous = this.current;
		if (previous === pick) {
			return;
		}
		const selection = pick.valueSelection;
		this.current = pick;
		if (pick.contextKey) {
			this.contextKeys.add(pick.contextKey);
		}
		previous?.notifyHidden(QuickInputHideReason.Other);
		this.passwordInput.value = pick.password ? this.createInput(true) : undefined;
		this.input.value = pick.value;
		this.select(pick, selection);
		this.didChange.fire();
		this.didShow.fire();
	}

	isShown(pick: TerminalQuickPick): boolean {
		return this.current === pick;
	}

	hide(pick: TerminalQuickPick, reason: QuickInputHideReason): void {
		if (this.current === pick) {
			this.current = undefined;
			this.passwordInput.clear();
			pick.notifyHidden(reason);
			this.didChange.fire();
		}
	}

	update(pick: TerminalQuickPick): void {
		if (this.current === pick) {
			this.input.value = pick.value;
			this.didChange.fire();
		}
	}

	select(pick: TerminalQuickPick, selection: readonly [number, number] | undefined): void {
		if (this.current === pick) {
			this.input.select(...(selection ?? []));
		}
	}

	selectionOf(pick: TerminalQuickPick): readonly [number, number] | undefined {
		return this.current === pick ? this.input.selection : undefined;
	}
	//#endregion

	private async whenResultsReady(): Promise<TerminalQuickPick | undefined> {
		if (this.current) {
			await this.whenIdle(this.current);
		}
		return this.current;
	}

	/** A question that covers the list also ends the waiting. */
	private async whenIdle(pick: TerminalQuickPick): Promise<void> {
		if (pick.isSettled) {
			return;
		}
		let timer: NodeJS.Timeout | undefined;
		await Promise.race([
			Event.toPromise(Event.any(pick.onDidSettle, this.didShow.event)),
			new Promise(resolve => (timer = setTimeout(resolve, RESULTS_WAIT_MS))),
		]);
		clearTimeout(timer);
	}

	/** A question about one of the given items, with filtering while typing. */
	private async pick(
		items: readonly QuickPickInput[] | Promise<readonly QuickPickInput[]>,
		options: IPickOptions<IQuickPickItem> = {},
	): Promise<IQuickPickItem | undefined> {
		const [allItems, activeItem] = await Promise.all([items, options.activeItem]);
		const pick = new TerminalQuickPick(QuickInputType.QuickPick, this);
		const filter = (): void => {
			pick.items = allItems.flatMap(item => filterItem(item, pick.value));
		};
		pick.placeholder = options.placeHolder;
		filter();
		if (activeItem) {
			pick.activeItems = [activeItem];
		}
		return new Promise(resolve => {
			pick.onDidChangeValue(filter);
			pick.onDidChangeActive(([item]) => item && options.onDidFocus?.(item));
			pick.onDidAccept(() => pick.hide());
			pick.onDidHide(() => {
				resolve(pick.selectedItems[0]);
				pick.dispose();
			});
			pick.show();
		});
	}
}

/** Replaces the window's buttons: says what the keys will do. */
function buttonHint({ activeItems, okLabel, customLabel }: TerminalQuickPick): string {
	const enter = `Enter: ${activeItems.length ? 'Select' : (okLabel ?? 'OK')}`;
	return customLabel ? `${enter}   Escape: ${customLabel}` : enter;
}

function filterItem(item: IQuickPickItem | IQuickPickSeparator, filter: string): IQuickPickItem[] {
	if (item.type === 'separator') {
		return [];
	}
	// The same object, because the command recognizes the choice by it.
	const label = matchesFuzzy(filter, item.label);
	return label ? [Object.assign(item, { highlights: { label } })] : [];
}
