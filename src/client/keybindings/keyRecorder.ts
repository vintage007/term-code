import type { KeyCodeChord, ResolvedKeybinding } from '../../upstream/commands.js';
import { characterKey, type InputEvent, type KeyEvent } from '../terminal/input.js';
import { toChord, toKeybinding } from '../workbench/keybindings.js';

/** How many parts the longest shortcut that can be recorded has. It is the same in VS Code. */
const MAX_CHORDS = 2;

/** The keys that make up a terminal event. Ordinary characters arrive as text, sometimes several at once. */
export function pressedKeys(event: InputEvent): KeyEvent[] {
	return event.type === 'key' ? [event] : event.type === 'text' ? Array.from(event.text, char => characterKey(char)) : [];
}

export const isPlainKey = (event: KeyEvent, key: string): boolean =>
	event.key === key && !event.ctrl && !event.shift && !event.alt && !event.meta;

/** Collects pressed keys into a shortcut of at most two parts. The next key after a complete shortcut starts a new one. */
export class KeyRecorder {
	private chords: readonly KeyCodeChord[] = [];

	/** Returns `false` for a character that cannot be written in `keybindings.json`, e.g. "ć". */
	press(event: KeyEvent): boolean {
		const chord = toChord(event);
		if (chord.isModifierKey()) {
			return false;
		}
		this.chords = [...(this.chords.length < MAX_CHORDS ? this.chords : []), chord];
		return true;
	}

	clear(): void {
		this.chords = [];
	}

	get keybinding(): ResolvedKeybinding | undefined {
		return this.chords.length ? toKeybinding(this.chords) : undefined;
	}

	/** The shortcut as written in `keybindings.json`, e.g. `ctrl+k ctrl+s`; empty when nothing was recorded. */
	get label(): string {
		return this.keybinding?.getUserSettingsLabel() ?? '';
	}
}
