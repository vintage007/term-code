import {
	KeybindingResolver,
	KeybindingsRegistry,
	KeyCode,
	KeyCodeChord,
	KeyCodeUtils,
	OperatingSystem,
	ResolvedKeybindingItem,
	ResultKind,
	USLayoutResolvedKeybinding,
	type Keybinding,
	type ResolvedKeybinding,
} from '../../upstream/commands.js';
import { Disposable, Emitter, type ContextKeyService } from '../../upstream/editor.js';
import { KeybindingParser, type IKeybindingService, type IUserKeybindingItem } from '../../upstream/keybindings.js';
import type { KeyEvent } from '../terminal/input.js';

/** The terminal does not pass on `Cmd`, so on every system the VS Code shortcuts for Linux apply. */
export const KEYMAP = OperatingSystem.Linux;

export type KeyResolution =
	| { readonly kind: 'command'; readonly id: string; readonly args: unknown; readonly isChord: boolean }
	/** The first part of a two-part shortcut, e.g. `Ctrl+K`. */
	| { readonly kind: 'chord'; readonly label: string }
	/** `failedChord` is a two-part shortcut that means nothing, e.g. `Ctrl+K, Q`. */
	| { readonly kind: 'none'; readonly failedChord: string | undefined };

/** VS Code shortcuts, ours and the user's, resolved by the same code as in VS Code. */
export class Keybindings extends Disposable {
	/** The part of the VS Code service used by the command palette and the shortcuts editor. */
	readonly service = {
		getKeybindings: () => this.resolver.getKeybindings(),
		getDefaultKeybindings: () => this.resolver.getDefaultKeybindings(),
		lookupKeybinding: (command: string) => this.lookup(command),
		resolveUserBinding: (key: string) => {
			const keybinding = KeybindingParser.parseKeybinding(key);
			return keybinding ? resolveKeybinding(keybinding) : [];
		},
	} as unknown as IKeybindingService;

	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly defaults: ResolvedKeybindingItem[];
	private resolver: KeybindingResolver;
	/** The keys that the user's shortcuts start with. */
	private userKeys: ReadonlySet<string> = new Set();
	private chords: { readonly dispatch: string; readonly label: string }[] = [];

	constructor(private readonly contextKeys: ContextKeyService) {
		super();
		this.defaults = KeybindingsRegistry.getDefaultKeybindingsForOS(KEYMAP).flatMap(({ keybinding, command, commandArgs, when }) => {
			const resolved = keybinding ? resolveKeybinding(keybinding) : [];
			return resolved.map(value => new ResolvedKeybindingItem(value, command, commandArgs, when ?? undefined, true, null, false));
		});
		this.resolver = new KeybindingResolver(this.defaults, [], () => undefined);
	}

	/** The user's shortcuts take precedence. A command with a minus at the start removes a default shortcut. */
	setUserKeybindings(items: readonly IUserKeybindingItem[]): void {
		const overrides = items.flatMap(({ keybinding, command, commandArgs, when }) => {
			// Without a key the entry can still remove all shortcuts of a command.
			const resolved = keybinding ? resolveKeybinding(keybinding) : [undefined];
			return resolved.map(value => new ResolvedKeybindingItem(value, command, commandArgs, when, false, null, false));
		});
		this.resolver = new KeybindingResolver(this.defaults, overrides, () => undefined);
		this.userKeys = new Set(overrides.flatMap(({ chords }) => chords.slice(0, 1)));
		this.cancelChord();
		this.didChange.fire();
	}

	resolve(event: KeyEvent): KeyResolution {
		const chord = toChord(event),
			dispatch = dispatchOf(event),
			label = (chord.keyCode !== KeyCode.Unknown && toKeybinding([chord]).getLabel()) || event.key,
			previous = this.chords;
		const result = this.resolver.resolve(
			this.contextKeys.getContext(null),
			previous.map(part => part.dispatch),
			dispatch,
		);
		if (result.kind === ResultKind.MoreChordsNeeded) {
			this.chords = [...previous, { dispatch, label }];
			return { kind: 'chord', label };
		}
		this.chords = [];
		return result.kind === ResultKind.KbFound && result.commandId
			? { kind: 'command', id: result.commandId, args: result.commandArgs, isChord: previous.length > 0 }
			: { kind: 'none', failedChord: previous.length ? [...previous.map(part => part.label), label].join(', ') : undefined };
	}

	/** The user assigned something to this key. By default, ordinary characters in a text field are always typing. */
	isUserKey(event: KeyEvent): boolean {
		return this.userKeys.has(dispatchOf(event));
	}

	/** Waits for the second part of a shortcut, e.g. after `Ctrl+K`. */
	get isChordPending(): boolean {
		return this.chords.length > 0;
	}

	cancelChord(): void {
		this.chords = [];
	}

	lookup(command: string): ResolvedKeybinding | undefined {
		return this.resolver.lookupPrimaryKeybinding(command, this.contextKeys)?.resolvedKeybinding;
	}

	label(command: string): string {
		return this.lookup(command)?.getLabel() ?? '';
	}
}

export function toChord({ key, ctrl, shift, alt, meta }: KeyEvent): KeyCodeChord {
	const code = KeyCodeUtils.fromUserSettings(key);
	return new KeyCodeChord(ctrl, shift, alt, meta, code === KeyCode.Unknown ? KeyCodeUtils.fromString(key) : code);
}

export const toKeybinding = (chords: readonly KeyCodeChord[]): ResolvedKeybinding => new USLayoutResolvedKeybinding([...chords], KEYMAP);

/** The terminal sends characters, not key positions, so the US layout always applies. */
export const resolveKeybinding = (keybinding: Keybinding): ResolvedKeybinding[] =>
	USLayoutResolvedKeybinding.resolveKeybinding(keybinding, KEYMAP);

/** The notation of a key by which VS Code looks for a shortcut. */
const dispatchOf = (event: KeyEvent): string => USLayoutResolvedKeybinding.getDispatchStr(toChord(event)) ?? event.key;
