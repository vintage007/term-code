import { MenuId, MenuRegistry, type ResolvedKeybinding } from '../../upstream/commands.js';
import { Disposable, EditorExtensionsRegistry, Emitter, type ContextKeyService } from '../../upstream/editor.js';
import {
	CONTEXT_KEYBINDING_FOCUS,
	CONTEXT_KEYBINDINGS_EDITOR,
	CONTEXT_KEYBINDINGS_SEARCH_FOCUS,
	CONTEXT_KEYBINDINGS_SEARCH_HAS_VALUE,
	KeybindingsEditorModel,
	type IExtensionService,
	type IKeybindingItemEntry,
	type KeybindingsEditingService,
} from '../../upstream/keybindings.js';
import type { TerminalCodeEditor } from '../editor/codeEditor.js';
import { formAction, formRow } from '../editor/form.js';
import type { RenderedView } from '../editor/renderer.js';
import type { EditorServices } from '../editor/services.js';
import { TextInput } from '../editor/textInput.js';
import type { InputEvent } from '../terminal/input.js';
import type { MouseTarget } from '../terminal/mouse.js';
import { fit, withTarget, type Row } from '../terminal/screen.js';
import { KEYMAP, type Keybindings } from '../workbench/keybindings.js';
import { ListViewport, type ListView } from '../workbench/list.js';
import { isPlainKey, KeyRecorder, pressedKeys } from './keyRecorder.js';
import { findWhenError } from './keybindingsFile.js';
import * as renderer from './renderer.js';
import type { UserKeybindings } from './userKeybindings.js';

/** A place that can have the focus. */
type Stop = 'search' | 'record' | 'sort' | 'list';

const BACKGROUND = 'editor.background',
	FOREGROUND = 'foreground';
/** The search line and the table header. */
const HEADER_ROWS = 2;
/** In a lower window the description of the selected shortcut and the hints would take up the whole list. */
const MIN_ROWS_WITH_FOOTER = 12;
const SEARCH_PLACEHOLDER = 'Type to search in keybindings',
	RECORDING_PLACEHOLDER = 'Recording Keys. Press Escape to exit',
	WHEN_PLACEHOLDER = 'Type when context. Press Enter to confirm or Escape to cancel.';

export interface KeybindingsEditorHost {
	copy(text: string): void;
	reportError(message: string): void;
	/** The following keys wait for the result, because they already concern the changed shortcuts. */
	navigate<T>(change: Promise<T>): Promise<T>;
}

/** Recording a new shortcut in a window above the list. */
interface Recording {
	readonly recorder: KeyRecorder;
	warning: string | undefined;
	readonly accept: (key: string) => void;
}

/**
 * The "Keyboard Shortcuts" tab. Corresponds to `keybindingsEditor.ts` from VS Code: the list, filtering and saving are original, and here
 * is the keyboard and mouse handling and drawing. The right-click menu is replaced by a list of actions, which the space bar opens too.
 */
export class KeybindingsEditor extends Disposable implements ListView {
	readonly name = 'Keyboard Shortcuts';
	readonly isDirty = false;
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;

	private readonly model: KeybindingsEditorModel;
	private readonly search: TextInput;
	private readonly labels = commandLabels();
	private stop: Stop = 'search';
	private isRecordingSearch = false;
	private isSortedByPrecedence = false;
	private readonly searchRecorder = new KeyRecorder();
	private recording: Recording | undefined;
	private entries: readonly IKeybindingItemEntry[] = [];
	private focusedIndex = 0;
	private readonly viewport = new ListViewport();
	private listRows = 1;
	private refreshing: Promise<void>;

	constructor(
		private readonly services: EditorServices,
		private readonly keybindings: Keybindings,
		private readonly user: UserKeybindings,
		private readonly editing: KeybindingsEditingService,
		private readonly host: KeybindingsEditorHost,
	) {
		super();
		this.model = this._register(
			new KeybindingsEditorModel(KEYMAP, keybindings.service, { extensions: [] } as unknown as IExtensionService),
		);
		this.search = this._register(new TextInput(services, SEARCH_PLACEHOLDER));
		this._register(
			this.search.onDidChange(() => {
				this.focusIndex(0);
				this.filter();
			}),
		);
		this._register(this.search.editor.onDidChange(() => this.didChange.fire()));
		this._register(this.search.onWillFocus(() => this.focusClicked('search')));
		this._register(keybindings.onDidChange(() => (this.refreshing = this.refresh())));
		this.refreshing = this.refresh();
	}

	//#region List
	get pageSize(): number {
		return this.listRows;
	}
	/** The field that receives typing. */
	get focusedInput(): TerminalCodeEditor | undefined {
		return this.stop === 'search' ? this.search.editor : undefined;
	}
	private get focused(): IKeybindingItemEntry | undefined {
		return this.entries[this.focusedIndex];
	}

	/** The up arrow from the first line goes back to the search field, as in project search. */
	move(delta: number): void {
		if (delta === -1 && this.focusedIndex === 0) {
			this.focusSearch();
			return;
		}
		this.focusIndex(Math.max(0, Math.min(this.entries.length - 1, this.focusedIndex + delta)));
	}
	scroll(lines: number): void {
		this.viewport.scroll(lines);
		this.didChange.fire();
	}
	private focusIndex(index: number): void {
		this.focusedIndex = index;
		this.viewport.follow();
		this.didChange.fire();
	}
	collapseOrFocusParent(): void {
		// The list has no child items.
	}
	expandOrFocusChild(): void {
		// As above.
	}

	focusSearch(): void {
		this.focusStop('search');
		this.search.select();
	}
	focusList(): void {
		if (this.entries.length) {
			this.focusStop('list');
		}
	}
	private focusStop(stop: Stop): void {
		this.stop = stop;
		this.isRecordingSearch &&= stop === 'search';
		this.didChange.fire();
	}
	private focusClicked(stop: Stop): void {
		this.services.host.focusEditor();
		this.focusStop(stop);
	}
	private buttonTarget(stop: 'record' | 'sort'): MouseTarget {
		return { press: () => this.focusClicked(stop), click: () => this.press(stop) };
	}
	/** As in VS Code: a double click changes the shortcut, and the right button shows all actions. */
	private entryTarget(index: number): MouseTarget {
		return {
			press: ({ button, clicks }) => {
				this.focusIndex(index);
				this.focusClicked('list');
				if (button === 'right') {
					void this.showActions().catch(error => this.host.reportError(error.message));
				} else if (button === 'left' && clicks === 2) {
					this.define(false);
				}
			},
		};
	}

	private async refresh(): Promise<void> {
		try {
			await this.model.resolve(this.labels);
			this.filter(this.focused?.id);
		} catch (error) {
			this.host.reportError(`Unable to list keybindings: ${error.message}`);
		}
	}

	/** Without `focusedId`, or when that item no longer exists, the selection stays at the same place on the list. */
	private filter(focusedId?: string): void {
		this.entries = this.model.fetch(this.search.value, this.isSortedByPrecedence);
		const index = focusedId === undefined ? -1 : this.entries.findIndex(({ id }) => id === focusedId);
		this.focusedIndex = index < 0 ? Math.max(0, Math.min(this.focusedIndex, this.entries.length - 1)) : index;
		if (this.stop === 'list' && !this.entries.length) {
			this.focusStop('search');
		}
		this.didChange.fire();
	}
	//#endregion

	//#region Search
	clearSearch(): void {
		this.search.value = '';
	}
	toggleSortByPrecedence(): void {
		this.isSortedByPrecedence = !this.isSortedByPrecedence;
		this.filter(this.focused?.id);
	}
	/** Instead of typing the name of a shortcut, it is enough to press it. */
	toggleSearchRecording(): void {
		const isRecording = !this.isRecordingSearch;
		this.focusStop('search');
		this.isRecordingSearch = isRecording;
		this.searchRecorder.clear();
	}
	showSame(): void {
		const key = this.focused && keyOf(this.focused);
		if (key) {
			this.search.value = `"${key}"`;
		}
	}

	private recordSearch(event: InputEvent): void {
		for (const key of pressedKeys(event)) {
			if (isPlainKey(key, 'escape')) {
				this.isRecordingSearch = false;
			} else if (this.searchRecorder.press(key)) {
				this.search.value = `"${this.searchRecorder.label}"`;
			}
		}
	}
	//#endregion

	//#region Changing shortcuts
	/** Asks for keys and changes the selected shortcut. `isAdded` adds another shortcut to the same command. */
	define(isAdded: boolean): void {
		const entry = this.focused;
		if (entry) {
			this.recording = {
				recorder: new KeyRecorder(),
				warning: undefined,
				accept: key => void this.update(entry, key, entry.keybindingItem.when, isAdded),
			};
			this.didChange.fire();
		}
	}

	/** Asks for a condition and does not accept an invalid one. */
	defineWhen(): void {
		const entry = this.focused,
			key = entry && keyOf(entry);
		if (!entry || !key) {
			return;
		}
		const { when } = entry.keybindingItem,
			box = this.services.host.quickInput().createInputBox();
		const validate = (): string | undefined => (box.value.trim() ? findWhenError(box.value) : undefined);
		box.placeholder = WHEN_PLACEHOLDER;
		box.value = when;
		box.valueSelection = [when.length, when.length];
		box.onDidChangeValue(() => (box.validationMessage = validate()));
		box.onDidAccept(() => {
			if (!validate()) {
				box.hide();
				void this.update(entry, key, box.value.trim(), false);
			}
		});
		box.onDidHide(() => box.dispose());
		box.show();
	}

	async remove(): Promise<void> {
		const item = this.focused?.keybindingItem;
		if (item?.keybinding) {
			await this.edit(() => this.editing.removeKeybinding(item.keybindingItem));
		}
	}

	/** Restores the command's default shortcuts. */
	async reset(): Promise<void> {
		const item = this.focused?.keybindingItem;
		if (item && !item.keybindingItem.isDefault && (await this.edit(() => this.editing.resetKeybinding(item.keybindingItem)))) {
			this.focusEntry(item.command);
		}
	}

	private async update(entry: IKeybindingItemEntry, key: string, when: string, isAdded: boolean): Promise<void> {
		const { keybindingItem: item } = entry;
		if (key === keyOf(entry) && when === item.when) {
			return;
		}
		const change = (): Promise<void> =>
			isAdded
				? this.editing.addKeybinding(item.keybindingItem, key, when || undefined)
				: this.editing.editKeybinding(item.keybindingItem, key, when || undefined);
		if (await this.edit(change)) {
			this.focusEntry(item.command, key);
		}
	}

	/** Returns `true` when the change is in the file and already works. */
	private edit(change: () => Promise<void>): Promise<boolean> {
		const apply = async (): Promise<boolean> => {
			try {
				await change();
			} catch (error) {
				this.host.reportError(`Unable to change the keybinding: ${error.message}`);
				return false;
			}
			await this.user.load();
			await this.refreshing;
			return true;
		};
		return this.host.navigate(apply());
	}

	/** After a change the line moves to another place on the list, so the selection follows it. */
	private focusEntry(command: string, key?: string): void {
		const index = this.entries.findIndex(entry => entry.keybindingItem.command === command && (!key || keyOf(entry) === key));
		if (index >= 0) {
			this.focusIndex(index);
		}
	}
	//#endregion

	copyEntry(): void {
		const { focused } = this;
		if (focused) {
			const { command, when } = focused.keybindingItem;
			this.host.copy(JSON.stringify({ key: keyOf(focused), command, ...(when ? { when } : {}) }, null, '  '));
		}
	}
	copyCommand(): void {
		this.host.copy(this.focused?.keybindingItem.command ?? '');
	}
	copyTitle(): void {
		this.host.copy(this.focused?.keybindingItem.commandLabel ?? '');
	}

	/** Everything that can be done with the selected shortcut. */
	async showActions(): Promise<void> {
		const item = this.focused?.keybindingItem;
		if (!item) {
			return;
		}
		const isBound = Boolean(item.keybinding);
		const actions: readonly (readonly [isShown: boolean, id: string, label: string, run: () => void | Promise<void>])[] = [
			[true, 'defineKeybinding', isBound ? 'Change Keybinding...' : 'Add Keybinding...', () => this.define(false)],
			[isBound, 'addKeybinding', 'Add Keybinding...', () => this.define(true)],
			[isBound, 'removeKeybinding', 'Remove Keybinding', () => this.remove()],
			[!item.keybindingItem.isDefault, 'resetKeybinding', 'Reset Keybinding', () => this.reset()],
			[isBound, 'defineWhenExpression', 'Change When Expression', () => this.defineWhen()],
			[isBound, 'showConflicts', 'Show Same Keybindings', () => this.showSame()],
			[true, 'copyKeybindingEntry', 'Copy', () => this.copyEntry()],
			[true, 'copyCommandKeybindingEntry', 'Copy Command ID', () => this.copyCommand()],
			[Boolean(item.commandLabel), 'copyCommandTitle', 'Copy Command Title', () => this.copyTitle()],
		];
		const choices = actions
			.filter(([isShown]) => isShown)
			.map(([, id, label, run]) => ({ label, run, keybinding: this.keybindings.lookup(`keybindings.editor.${id}`) }));
		const picked = await this.services.host.quickInput().pick(choices, { placeHolder: item.commandLabel || item.command });
		await picked?.run();
	}

	private recordKeys(recording: Recording, event: InputEvent): void {
		const { recorder, accept } = recording;
		for (const key of pressedKeys(event)) {
			const isEnter = isPlainKey(key, 'enter');
			if (isEnter || isPlainKey(key, 'escape')) {
				const { label } = recorder;
				if (isEnter || !label) {
					this.recording = undefined;
				}
				if (isEnter && label) {
					accept(label);
				}
				recorder.clear();
				recording.warning = undefined;
			} else {
				recording.warning = recorder.press(key) ? undefined : `'${key.key}' cannot be used in a keybinding.`;
			}
		}
	}

	/** Returns `true` when the event was handled and goes neither to the shortcuts nor to the search field. */
	handleInput(event: InputEvent): boolean {
		if (this.recording) {
			this.recordKeys(this.recording, event);
			return true;
		}
		if (this.isRecordingSearch) {
			this.recordSearch(event);
			return true;
		}
		if (this.stop === 'search' && event.type === 'key' && isPlainKey(event, 'enter')) {
			this.focusList();
			return true;
		}
		const isOnButton = this.stop === 'record' || this.stop === 'sort',
			action = formAction(event, isOnButton);
		if (action === 'next' || action === 'previous') {
			const stops: readonly Stop[] = ['search', 'record', 'sort', ...(this.entries.length ? (['list'] as const) : [])];
			this.focusStop(stops[(stops.indexOf(this.stop) + (action === 'next' ? 1 : -1) + stops.length) % stops.length]!);
		} else if (action === 'press') {
			this.press(this.stop);
		}
		return action !== undefined;
	}

	private press(stop: Stop): void {
		if (stop === 'record') {
			this.toggleSearchRecording();
		} else if (stop === 'sort') {
			this.toggleSortByPrecedence();
		}
	}
	cancelRecording(): void {
		this.recording = undefined;
		this.didChange.fire();
	}

	//#region Drawing
	render(width: number, rows: number, hasFocus: boolean): RenderedView {
		const { theme } = this.services,
			footer = rows >= MIN_ROWS_WITH_FOOTER ? this.footerRows(width) : [];
		const { row, cursor } = formRow(theme, {
			width: width - 2,
			background: BACKGROUND,
			foreground: FOREGROUND,
			input: this.search,
			hasInputFocus: hasFocus && this.stop === 'search',
			placeholder: this.isRecordingSearch ? RECORDING_PLACEHOLDER : SEARCH_PLACEHOLDER,
			buttons: [
				{
					label: 'Record',
					isOn: this.isRecordingSearch,
					hasFocus: hasFocus && this.stop === 'record',
					target: this.buttonTarget('record'),
				},
				{ label: 'Sort', isOn: this.isSortedByPrecedence, hasFocus: hasFocus && this.stop === 'sort', target: this.buttonTarget('sort') },
			],
		});
		const bg = theme.color(BACKGROUND);
		this.listRows = Math.max(1, rows - HEADER_ROWS - footer.length);
		return {
			rows: [
				fit([{ text: ' ', fg: bg, bg }, ...row], width, bg),
				renderer.headerRow(theme, width),
				...this.entryRows(width, hasFocus),
				...footer,
			].slice(0, rows),
			cursor: cursor === undefined ? undefined : { x: cursor + 1, y: 0 },
		};
	}

	/** The shortcut recording window; no value when nothing is being recorded. */
	renderRecorder(width: number): { rows: Row[]; cursor: { x: number; y: number } } | undefined {
		if (!this.recording) {
			return undefined;
		}
		const { recorder, warning } = this.recording,
			{ label } = recorder,
			{ x, y } = renderer.RECORDER_FIELD;
		const names = label ? this.model.fetch(`"${label}"`).map(({ keybindingItem: item }) => item.commandLabel || item.command) : [];
		return {
			rows: renderer.recorder(this.services.theme, width, { label, warning, existing: [...new Set(names)] }),
			cursor: { x: x + label.length, y },
		};
	}

	private entryRows(width: number, hasFocus: boolean): Row[] {
		const { theme } = this.services,
			bg = theme.color(BACKGROUND);
		const top = this.viewport.update(this.focusedIndex, this.listRows, this.entries.length);
		if (!this.entries.length) {
			const note = renderer.noteRow(theme, width, 'No matching keybindings');
			return Array.from({ length: this.listRows }, (_, y) => (y ? fit([], width, bg) : note));
		}
		return Array.from({ length: this.listRows }, (_, y) => {
			const entry = this.entries[top + y];
			if (!entry) {
				return fit([], width, bg);
			}
			const state = { isFocused: entry === this.focused, hasListFocus: hasFocus && this.stop === 'list' };
			return withTarget(renderer.entryRow(theme, width, entry, state), this.entryTarget(top + y));
		});
	}

	private footerRows(width: number): Row[] {
		const { theme } = this.services;
		return [...renderer.detailRows(theme, width, this.focused), renderer.hintRow(theme, width, this.hints())];
	}

	private hints(): renderer.Hint[] {
		const hint = (command: string, text: string): renderer.Hint => ({ key: this.keybindings.label(command), text });
		if (this.isRecordingSearch) {
			return [{ key: 'Escape', text: 'Stop Recording Keys' }];
		}
		if (this.stop !== 'list') {
			return [
				{ key: 'Enter', text: 'Go to List' },
				hint('keybindings.editor.recordSearchKeys', 'Record Keys'),
				hint('keybindings.editor.toggleSortByPrecedence', 'Sort by Precedence'),
			];
		}
		const isBound = this.focused !== undefined && keyOf(this.focused) !== '',
			change = hint('keybindings.editor.defineKeybinding', isBound ? 'Change' : 'Add'),
			more = hint('list.toggleExpand', 'More');
		return isBound
			? [change, more, hint('keybindings.editor.addKeybinding', 'Add'), hint('keybindings.editor.removeKeybinding', 'Remove')]
			: [change, more];
	}
	//#endregion

	get isSearchFocused(): boolean {
		return this.stop === 'search';
	}
	get isListFocused(): boolean {
		return this.stop === 'list' && this.focused !== undefined;
	}
	get hasSearchValue(): boolean {
		return this.search.value !== '';
	}
}

/** The shortcut as written in `keybindings.json`; empty when the command has none, which the type from VS Code does not say. */
function keyOf({ keybindingItem: { keybinding } }: IKeybindingItemEntry): string {
	return (keybinding as ResolvedKeybinding | undefined)?.getUserSettingsLabel() ?? '';
}

/** Context keys from VS Code. Without the shortcuts tab, or without its focus, all of them are off. */
export function updateKeybindingsContextKeys(contextKeys: ContextKeyService, editor: KeybindingsEditor | undefined): void {
	CONTEXT_KEYBINDINGS_EDITOR.bindTo(contextKeys).set(editor !== undefined);
	CONTEXT_KEYBINDINGS_SEARCH_FOCUS.bindTo(contextKeys).set(editor?.isSearchFocused ?? false);
	CONTEXT_KEYBINDINGS_SEARCH_HAS_VALUE.bindTo(contextKeys).set(editor?.hasSearchValue ?? false);
	CONTEXT_KEYBINDING_FOCUS.bindTo(contextKeys).set(editor?.isListFocused ?? false);
}

/** Command names from the same sources as in VS Code: the editor actions and the command palette. */
function commandLabels(): Map<string, string> {
	const labels = new Map(Array.from(EditorExtensionsRegistry.getEditorActions(), ({ id, label }) => [id, label]));
	for (const item of MenuRegistry.getMenuItems(MenuId.CommandPalette)) {
		if ('command' in item) {
			const { id, title } = item.command;
			labels.set(id, typeof title === 'string' ? title : title.value);
		}
	}
	return labels;
}
