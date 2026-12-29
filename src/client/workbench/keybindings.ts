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

/** Terminal nie przekazuje `Cmd`, więc na każdym systemie obowiązują skróty VS Code dla Linuksa. */
export const KEYMAP = OperatingSystem.Linux;

export type KeyResolution =
	| { readonly kind: 'command'; readonly id: string; readonly args: unknown; readonly isChord: boolean }
	/** Pierwsza część dwuczęściowego skrótu, np. `Ctrl+K`. */
	| { readonly kind: 'chord'; readonly label: string }
	/** `failedChord` to dwuczęściowy skrót, który nic nie znaczy, np. `Ctrl+K, Q`. */
	| { readonly kind: 'none'; readonly failedChord: string | undefined };

/** Skróty VS Code, nasze i użytkownika, rozstrzygane tym samym kodem co w VS Code. */
export class Keybindings extends Disposable {
	/** Ta część usługi VS Code, której używają paleta poleceń oraz edytor skrótów. */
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
	/** Klawisze, od których zaczynają się skróty użytkownika. */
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

	/** Skróty użytkownika mają pierwszeństwo. Polecenie z minusem na początku usuwa skrót domyślny. */
	setUserKeybindings(items: readonly IUserKeybindingItem[]): void {
		const overrides = items.flatMap(({ keybinding, command, commandArgs, when }) => {
			// Bez klawisza wpis może nadal usuwać wszystkie skróty polecenia.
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

	/** Użytkownik przypisał coś do tego klawisza. Domyślnie zwykłe znaki w polu tekstowym zawsze są pisaniem. */
	isUserKey(event: KeyEvent): boolean {
		return this.userKeys.has(dispatchOf(event));
	}

	/** Czeka na drugą część skrótu, np. po `Ctrl+K`. */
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

/** Terminal przesyła znaki, a nie położenie klawiszy, więc zawsze obowiązuje układ US. */
export const resolveKeybinding = (keybinding: Keybinding): ResolvedKeybinding[] =>
	USLayoutResolvedKeybinding.resolveKeybinding(keybinding, KEYMAP);

/** Zapis klawisza, po którym VS Code szuka skrótu. */
const dispatchOf = (event: KeyEvent): string => USLayoutResolvedKeybinding.getDispatchStr(toChord(event)) ?? event.key;
