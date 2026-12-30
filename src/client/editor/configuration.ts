import {
	AccessibilitySupport,
	ComputeOptionsMemory,
	ConfigurationChangedEvent,
	Disposable,
	editorOptionsRegistry,
	Emitter,
	FontInfo,
	type EditorOption,
	type FindComputedEditorOptionValueById,
	type IComputedEditorOptions,
	type IEditorConfiguration,
	type IEditorOptions,
	type IEnvironmentalOptions,
} from '../../upstream/editor.js';

/** Jedna komórka terminala to jeden „piksel” edytora, więc wszystkie wymiary VS Code są liczone w komórkach. */
const CELL_FONT = new FontInfo(
	{
		pixelRatio: 1,
		fontFamily: 'terminal',
		fontWeight: 'normal',
		fontSize: 1,
		fontFeatureSettings: '',
		fontVariationSettings: '',
		lineHeight: 1,
		letterSpacing: 0,
		isMonospace: true,
		typicalHalfwidthCharacterWidth: 1,
		typicalFullwidthCharacterWidth: 2,
		canUseHalfwidthRightwardsArrow: true,
		spaceWidth: 1,
		middotWidth: 1,
		wsmiddotWidth: 1,
		maxDigitWidth: 1,
	},
	true,
);

/** Elementy, których terminal nie rysuje, muszą mieć zerowy rozmiar, bo inaczej zabiorą miejsce tekstowi. */
const TERMINAL_OPTIONS: IEditorOptions = {
	glyphMargin: false,
	folding: false,
	minimap: { enabled: false },
	lineDecorationsWidth: 2,
	lineNumbersMinChars: 5,
	overviewRulerLanes: 0,
	scrollbar: { vertical: 'hidden', horizontal: 'hidden', verticalScrollbarSize: 0, horizontalScrollbarSize: 0, useShadows: false },
	smoothScrolling: false,
	stickyScroll: { enabled: false },
	fullwidthCharacterWidth: 'twoCells',
	revealHorizontalRightPadding: 4,
	padding: { top: 0, bottom: 0 },
};

/** Ustawienia `editor.*` dla edytora w terminalu. `own` to opcje, o których decyduje widok, a nie użytkownik. */
export const optionsForTerminal = (settings: IEditorOptions, own: IEditorOptions = {}): IEditorOptions => ({
	...settings,
	...TERMINAL_OPTIONS,
	...own,
});

class Options implements IComputedEditorOptions {
	readonly values: unknown[] = [];
	get<T extends EditorOption>(id: T): FindComputedEditorOptionValueById<T> {
		return this.values[id] as FindComputedEditorOptionValueById<T>;
	}
}

/** Opcje edytora VS Code obliczone dla terminala. */
export class TerminalEditorConfiguration extends Disposable implements IEditorConfiguration {
	readonly isSimpleWidget = false;
	readonly contextMenuId = undefined as never;
	readonly editorViewBackgrounds = undefined;
	options: Options;

	private readonly didChangeFast = this._register(new Emitter<ConfigurationChangedEvent>());
	private readonly didChange = this._register(new Emitter<ConfigurationChangedEvent>());
	readonly onDidChangeFast = this.didChangeFast.event;
	readonly onDidChange = this.didChange.event;

	private readonly memory = new ComputeOptionsMemory();
	private rawOptions: IEditorOptions;
	private size = { width: 80, height: 24 };
	private modelLineCount = 1;
	private viewLineCount = 1;
	private dominatedByLongLines = false;

	constructor(options: IEditorOptions = {}) {
		super();
		this.rawOptions = { ...TERMINAL_OPTIONS, ...options };
		this.options = this.compute();
	}

	getRawOptions(): IEditorOptions {
		return this.rawOptions;
	}
	updateOptions(options: Readonly<IEditorOptions>): void {
		this.rawOptions = { ...this.rawOptions, ...options };
		this.recompute();
	}
	observeContainer(size?: { readonly width: number; readonly height: number }): void {
		if (size) {
			this.size = size;
			this.recompute();
		}
	}
	setIsDominatedByLongLines(value: boolean): void {
		this.dominatedByLongLines = value;
		this.recompute();
	}
	setModelLineCount(count: number): void {
		this.modelLineCount = count;
		this.recompute();
	}
	setViewLineCount(count: number): void {
		this.viewLineCount = count;
		this.recompute();
	}
	setReservedHeight(): void {}
	setGlyphMarginDecorationLaneCount(): void {}

	private recompute(): void {
		const next = this.compute(),
			changed = next.values.map((value, id) => !equals(value, this.options.values[id]));
		if (!changed.includes(true)) {
			return;
		}
		this.options = next;
		const event = new ConfigurationChangedEvent(changed);
		this.didChangeFast.fire(event);
		this.didChange.fire(event);
	}

	private compute(): Options {
		const environment: IEnvironmentalOptions = {
			memory: this.memory,
			outerWidth: this.size.width,
			outerHeight: this.size.height,
			fontInfo: CELL_FONT,
			extraEditorClassName: '',
			isDominatedByLongLines: this.dominatedByLongLines,
			viewLineCount: this.viewLineCount,
			lineNumbersDigitCount: String(this.modelLineCount).length,
			emptySelectionClipboard: true,
			pixelRatio: 1,
			tabFocusMode: false,
			inputMode: 'insert',
			accessibilitySupport: AccessibilitySupport.Disabled,
			glyphMarginDecorationLaneCount: 1,
			editContextSupported: false,
		};
		const options = new Options(),
			raw = this.rawOptions as Record<string, unknown>;
		for (const option of editorOptionsRegistry) {
			options.values[option.id] = option.compute(
				environment,
				options,
				option.validate(option.name === '_never_' ? undefined : raw[option.name]),
			);
		}
		return options;
	}
}

function equals(a: unknown, b: unknown): boolean {
	if (a === b) {
		return true;
	}
	if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) {
		return false;
	}
	const left = a as Record<string, unknown>,
		right = b as Record<string, unknown>,
		keys = Object.keys(left);
	return keys.length === Object.keys(right).length && keys.every(key => equals(left[key], right[key]));
}
