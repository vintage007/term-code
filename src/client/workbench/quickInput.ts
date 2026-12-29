import { TextInput } from '../editor/textInput.js';
import type { EditorServices } from '../editor/services.js';
import type { Row } from '../terminal/screen.js';
import { Disposable, Emitter, Event } from '../../upstream/editor.js';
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
import * as views from './views.js';

const MAX_WIDTH = 80,
	MAX_LIST_ROWS = 20;
/** Tyle wierszy okna zostaje widocznych pod najdłuższą listą. */
const ROWS_LEFT_BELOW = 3;
/** Dłużej klawisze listy nie czekają na wyniki, żeby zawieszony dysk nie zablokował programu. */
const RESULTS_WAIT_MS = 1_000;

/** Lista wyboru z polem tekstowym. Odpowiada `QuickPick` i `InputBox` z VS Code; ma te pola, których używa jego kod. */
class TerminalQuickPick extends Disposable {
	placeholder: string | undefined;
	contextKey: string | undefined;
	validationMessage: string | undefined;
	itemActivation = ItemActivation.FIRST;
	selectedItems: readonly IQuickPickItem[] = [];
	scrollTop = 0;
	readonly keyMods = NO_KEY_MODS;

	private currentValue = '';
	private selection: readonly [number, number] | undefined;
	private allItems: readonly QuickPickInput[] = [];
	private activeIndex = 0;
	private isBusy = false;

	private readonly didChangeValue = this._register(new Emitter<string>());
	private readonly willAccept = this._register(new Emitter<IQuickPickWillAcceptEvent>());
	private readonly didAccept = this._register(new Emitter<IQuickPickDidAcceptEvent>());
	private readonly didChangeActive = this._register(new Emitter<IQuickPickItem[]>());
	private readonly didBecomeIdle = this._register(new Emitter<void>());
	private readonly didHideEmitter = this._register(new Emitter<IQuickInputHideEvent>());
	private readonly didDispose = this._register(new Emitter<void>());
	readonly onDidChangeValue = this.didChangeValue.event;
	readonly onWillAccept = this.willAccept.event;
	readonly onDidAccept = this.didAccept.event;
	readonly onDidChangeActive = this.didChangeActive.event;
	readonly onDidBecomeIdle = this.didBecomeIdle.event;
	readonly onDidHide = this.didHideEmitter.event;
	readonly onDispose = this.didDispose.event;
	/** Przyciski przy pozycjach wymagają myszy, której program jeszcze nie obsługuje. */
	readonly onDidTriggerItemButton = Event.None;
	readonly onDidTriggerSeparatorButton = Event.None;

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
		this.allItems = items;
		const last = this.choices.length - 1;
		this.scrollTop = 0;
		this.activate(
			this.itemActivation === ItemActivation.SECOND ? Math.min(1, last) : this.itemActivation === ItemActivation.LAST ? last : 0,
		);
		this.itemActivation = ItemActivation.FIRST;
	}

	/** Pozycje do wyboru, każda z nazwą grupy, którą zaczyna. */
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
		this.activate(Math.max(0, item ? this.choices.findIndex(choice => choice.item === item) : 0));
	}

	get busy(): boolean {
		return this.isBusy;
	}
	set busy(busy: boolean) {
		this.isBusy = busy;
		if (!busy) {
			this.didBecomeIdle.fire();
		}
		this.quickInput.update(this);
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
				return this.activate((this.activeIndex + last) % count);
			case QuickPickFocus.NextPage:
				return this.activate(Math.min(last, this.activeIndex + pageSize));
			case QuickPickFocus.PreviousPage:
				return this.activate(Math.max(0, this.activeIndex - pageSize));
			default:
				throw new Error(`Nieobsługiwany ruch po liście: ${focus}`);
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

	show(): void {
		this.quickInput.show(this);
	}
	hide(reason = QuickInputHideReason.Other): void {
		this.quickInput.hide(this, reason);
	}
	/** Wywołuje `QuickInput`, gdy lista zniknęła z ekranu. */
	notifyHidden(reason: QuickInputHideReason): void {
		this.didHideEmitter.fire({ reason });
	}

	private activate(index: number): void {
		this.activeIndex = Math.max(0, index);
		this.didChangeActive.fire([...this.activeItems]);
		this.quickInput.update(this);
	}
}

/** Lista wyboru nad oknem: paleta poleceń, szybkie otwieranie i pytania poleceń edytora. Naraz widać jedną. */
export class QuickInput extends Disposable {
	readonly service: IQuickInputService;
	readonly quickAccess: QuickAccessController;
	private readonly input: TextInput;
	private current: TerminalQuickPick | undefined;
	private readonly contextKeys = new Set<string>();
	private listRows = 1;
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	constructor(private readonly services: EditorServices) {
		super();
		this.input = this._register(new TextInput(services, ''));
		this._register(
			this.input.onDidChange(value => {
				if (this.current) {
					this.current.value = value;
				}
			}),
		);
		this._register(this.input.editor.onDidChange(() => this.didChange.fire()));
		this.service = {
			createQuickPick: () => new TerminalQuickPick(QuickInputType.QuickPick, this),
			createInputBox: () => new TerminalQuickPick(QuickInputType.InputBox, this),
			pick: (items: Parameters<QuickInput['pick']>[0], options?: IPickOptions<IQuickPickItem>) => this.pick(items, options),
		} as unknown as IQuickInputService;
		this.quickAccess = this._register(new QuickAccessController(this.service, services.instantiation, services.contextKeys));
	}

	get isVisible(): boolean {
		return this.current !== undefined;
	}
	get focusedInput(): TextInput['editor'] | undefined {
		return this.current && this.input.editor;
	}

	/** Przesuwa wybór. Czeka na wyniki dla wpisanego tekstu, żeby klawisz nie dotyczył poprzednich. */
	async focus(focus: QuickPickFocus): Promise<void> {
		(await this.whenResultsReady())?.focus(focus, this.listRows);
	}
	async accept(): Promise<void> {
		(await this.whenResultsReady())?.accept();
	}
	cancel(reason = QuickInputHideReason.Gesture): void {
		this.current?.hide(reason);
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
		const { choices, validationMessage } = current,
			maxRows = Math.min(MAX_LIST_ROWS, rows - views.QUICK_PICK_FRAME_ROWS - (validationMessage ? 1 : 0) - ROWS_LEFT_BELOW);
		this.listRows = Math.max(1, Math.min(maxRows, choices.length));
		const active = choices.findIndex(({ item }) => item === current.activeItems[0]);
		current.scrollTop = views.scrollTopFor(active, current.scrollTop, this.listRows, choices.length);
		return {
			x: Math.floor((columns - width) / 2),
			rows: views.quickPick(this.services.theme, width, {
				input: input.row,
				message: validationMessage,
				rows: choices.slice(current.scrollTop, current.scrollTop + this.listRows),
				activeItem: current.activeItems[0],
				isLoading: current.busy && !choices.length,
			}),
			cursor: input.cursor === undefined ? undefined : { x: views.QUICK_PICK_INPUT_X + input.cursor, y: 1 },
		};
	}

	//#region Wywołuje `TerminalQuickPick`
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
		this.input.value = pick.value;
		this.select(pick, selection);
		this.didChange.fire();
	}

	hide(pick: TerminalQuickPick, reason: QuickInputHideReason): void {
		if (this.current === pick) {
			this.current = undefined;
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
		if (this.current?.busy) {
			let timer: NodeJS.Timeout | undefined;
			await Promise.race([
				Event.toPromise(this.current.onDidBecomeIdle),
				new Promise(resolve => (timer = setTimeout(resolve, RESULTS_WAIT_MS))),
			]);
			clearTimeout(timer);
		}
		return this.current;
	}

	/** Pytanie o jedną z podanych pozycji, z filtrowaniem w trakcie pisania. */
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
			pick.onDidAccept(() => pick.hide());
			pick.onDidHide(() => {
				resolve(pick.selectedItems[0]);
				pick.dispose();
			});
			pick.show();
		});
	}
}

function filterItem(item: IQuickPickItem | IQuickPickSeparator, filter: string): IQuickPickItem[] {
	if (item.type === 'separator') {
		return [];
	}
	// Ten sam obiekt, bo po nim polecenie rozpoznaje wybór.
	const label = matchesFuzzy(filter, item.label);
	return label ? [Object.assign(item, { highlights: { label } })] : [];
}
