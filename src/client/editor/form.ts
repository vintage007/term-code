/** Wspólne części okien złożonych z pól tekstowych i przycisków: szukania w pliku i w projekcie. */
import type { InputEvent } from '../terminal/input.js';
import type { MouseTarget } from '../terminal/mouse.js';
import type { Row, Span } from '../terminal/screen.js';
import { cellWidth } from '../terminal/text.js';
import type { Theme } from '../theme.js';
import type { TextInput } from './textInput.js';

const MIN_INPUT_WIDTH = 6;

export interface FormButton {
	readonly label: string;
	readonly isOn: boolean;
	readonly hasFocus: boolean;
	readonly target: MouseTarget;
}

export interface FormRow {
	readonly row: Row;
	/** Kursor terminala pokazuje, gdzie jest fokus: w polu albo na przycisku. */
	readonly cursor: number | undefined;
}

export interface FormRowState {
	readonly width: number;
	/** Kolory okna z motywu. */
	readonly background: string;
	readonly foreground: string;
	readonly input: TextInput;
	readonly hasInputFocus: boolean;
	readonly placeholder?: string;
	readonly buttons: readonly FormButton[];
}

/** Pole, a za nim przyciski, każdy po jednej spacji. */
export function formRow(
	theme: Theme,
	{ width, background, foreground, input, hasInputFocus, placeholder, buttons }: FormRowState,
): FormRow {
	const bg = theme.color(background),
		buttonsWidth = buttons.reduce((sum, { label }) => sum + 1 + cellWidth(label), 0),
		inputWidth = Math.max(MIN_INPUT_WIDTH, width - buttonsWidth);
	const field = input.render(inputWidth, hasInputFocus, placeholder);
	const row: Span[] = [...field.row];
	let x = inputWidth,
		{ cursor } = field;
	for (const { label, isOn, hasFocus, target } of buttons) {
		row.push(
			{ text: ' ', fg: bg, bg },
			{
				text: label,
				fg: theme.color(isOn ? 'inputOption.activeForeground' : foreground, background),
				bg: isOn ? theme.color('inputOption.activeBackground', background) : bg,
				selected: isOn,
				target,
			},
		);
		if (hasFocus) {
			cursor = x + 1;
		}
		x += 1 + cellWidth(label);
	}
	return { row, cursor };
}

/** `ignore` oznacza klawisz, który na przycisku nic nie robi i nie może trafić dalej. */
export type FormAction = 'next' | 'previous' | 'press' | 'ignore';

/** Klawisze wspólne dla okien: Tab przenosi fokus, a spacja i Enter naciskają przycisk. */
export function formAction(event: InputEvent, isOnButton: boolean): FormAction | undefined {
	if (event.type === 'key' && !event.ctrl && !event.alt && !event.meta) {
		if (event.key === 'tab') {
			return event.shift ? 'previous' : 'next';
		}
		if (event.key === 'enter' && isOnButton) {
			return 'press';
		}
	}
	if (event.type === 'text' && isOnButton) {
		return event.text === ' ' ? 'press' : 'ignore';
	}
	return undefined;
}
