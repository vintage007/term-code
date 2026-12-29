import type { KeyCodeChord, ResolvedKeybinding } from '../../upstream/commands.js';
import { characterKey, type InputEvent, type KeyEvent } from '../terminal/input.js';
import { toChord, toKeybinding } from '../workbench/keybindings.js';

/** Tyle części ma najdłuższy skrót, który można nagrać. Tak samo jest w VS Code. */
const MAX_CHORDS = 2;

/** Klawisze, z których składa się zdarzenie terminala. Zwykłe znaki przychodzą jako tekst, nieraz po kilka naraz. */
export function pressedKeys(event: InputEvent): KeyEvent[] {
	return event.type === 'key' ? [event] : event.type === 'text' ? Array.from(event.text, char => characterKey(char)) : [];
}

export const isPlainKey = (event: KeyEvent, key: string): boolean =>
	event.key === key && !event.ctrl && !event.shift && !event.alt && !event.meta;

/** Zbiera naciśnięte klawisze w skrót, najwyżej dwuczęściowy. Następny klawisz po pełnym skrócie zaczyna nowy. */
export class KeyRecorder {
	private chords: readonly KeyCodeChord[] = [];

	/** Zwraca `false` dla znaku, którego nie da się zapisać w `keybindings.json`, np. „ć”. */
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

	/** Skrót w zapisie z `keybindings.json`, np. `ctrl+k ctrl+s`; pusty, gdy nic nie nagrano. */
	get label(): string {
		return this.keybinding?.getUserSettingsLabel() ?? '';
	}
}
