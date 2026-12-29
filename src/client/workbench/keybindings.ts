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
	| { readonly kind: 'none'; readonly wasChord: boolean };

/** Domyślne skróty VS Code oraz nasze, rozstrzygane tym samym kodem co w VS Code. */
export class Keybindings {
	private readonly resolver: KeybindingResolver;
	private chords: string[] = [];

	constructor(private readonly contextKeys: ContextKeyService) {
		const items = KeybindingsRegistry.getDefaultKeybindingsForOS(KEYMAP).flatMap(({ keybinding, command, commandArgs, when }) => {
			const resolved = keybinding ? USLayoutResolvedKeybinding.resolveKeybinding(keybinding, KEYMAP) : [];
			return resolved.map(value => new ResolvedKeybindingItem(value, command, commandArgs, when ?? undefined, true, null, false));
		});
		this.resolver = new KeybindingResolver(items, [], () => undefined);
	}

	resolve(event: KeyEvent): KeyResolution {
		const pressed = USLayoutResolvedKeybinding.getDispatchStr(toChord(event)),
			wasChord = this.chords.length > 0;
		if (!pressed) {
			return { kind: 'none', wasChord: false };
		}
		const result = this.resolver.resolve(this.contextKeys.getContext(null), this.chords, pressed);
		if (result.kind === ResultKind.MoreChordsNeeded) {
			this.chords.push(pressed);
			return { kind: 'chord', label: new USLayoutResolvedKeybinding([toChord(event)], KEYMAP).getLabel() ?? pressed };
		}
		this.chords = [];
		return result.kind === ResultKind.KbFound && result.commandId
			? { kind: 'command', id: result.commandId, args: result.commandArgs }
			: { kind: 'none', wasChord };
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
