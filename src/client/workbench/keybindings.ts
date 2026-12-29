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
	type ResolvedKeybinding,
} from '../../upstream/commands.js';
import type { ContextKeyService } from '../../upstream/editor.js';
import type { KeyEvent } from '../terminal/input.js';

/** Terminal nie przekazuje `Cmd`, więc na każdym systemie obowiązują skróty VS Code dla Linuksa. */
const KEYMAP = OperatingSystem.Linux;

export type KeyResolution =
	| { readonly kind: 'command'; readonly id: string; readonly args: unknown }
	/** Pierwsza część dwuczęściowego skrótu, np. `Ctrl+K`. */
	| { readonly kind: 'chord'; readonly label: string }
	/** `failedChord` to dwuczęściowy skrót, który nic nie znaczy, np. `Ctrl+K, Q`. */
	| { readonly kind: 'none'; readonly failedChord: string | undefined };

/** Domyślne skróty VS Code oraz nasze, rozstrzygane tym samym kodem co w VS Code. */
export class Keybindings {
	private readonly resolver: KeybindingResolver;
	private chords: { readonly dispatch: string; readonly label: string }[] = [];

	constructor(private readonly contextKeys: ContextKeyService) {
		const items = KeybindingsRegistry.getDefaultKeybindingsForOS(KEYMAP).flatMap(({ keybinding, command, commandArgs, when }) => {
			const resolved = keybinding ? USLayoutResolvedKeybinding.resolveKeybinding(keybinding, KEYMAP) : [];
			return resolved.map(value => new ResolvedKeybindingItem(value, command, commandArgs, when ?? undefined, true, null, false));
		});
		this.resolver = new KeybindingResolver(items, [], () => undefined);
	}

	resolve(event: KeyEvent): KeyResolution {
		const chord = toChord(event),
			dispatch = USLayoutResolvedKeybinding.getDispatchStr(chord) ?? event.key,
			label = (chord.keyCode !== KeyCode.Unknown && new USLayoutResolvedKeybinding([chord], KEYMAP).getLabel()) || event.key,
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
			? { kind: 'command', id: result.commandId, args: result.commandArgs }
			: { kind: 'none', failedChord: previous.length ? [...previous.map(part => part.label), label].join(', ') : undefined };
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

function toChord({ key, ctrl, shift, alt, meta }: KeyEvent): KeyCodeChord {
	const code = KeyCodeUtils.fromUserSettings(key);
	return new KeyCodeChord(ctrl, shift, alt, meta, code === KeyCode.Unknown ? KeyCodeUtils.fromString(key) : code);
}
