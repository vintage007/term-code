import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InputDecoder, type InputEvent } from '../../src/client/terminal/input.js';

const showModifiers = ({ shift, alt, ctrl }: { shift: boolean; alt: boolean; ctrl: boolean }): string =>
	[ctrl && 'ctrl+', shift && 'shift+', alt && 'alt+'].filter(Boolean).join('');
const show = (event: InputEvent): string =>
	event.type === 'key'
		? [event.ctrl && 'ctrl', event.shift && 'shift', event.alt && 'alt', event.meta && 'meta', event.key].filter(Boolean).join('+')
		: event.type === 'text' || event.type === 'paste'
			? `${event.type}:${event.text}`
			: event.type === 'mouse'
				? `${showModifiers(event)}${event.button} ${event.action} ${event.x},${event.y}`
				: event.type === 'wheel'
					? `${showModifiers(event)}wheel ${event.deltaX},${event.deltaY} ${event.x},${event.y}`
					: event.type === 'hover'
						? `hover ${event.x},${event.y}`
						: event.type;

function decode(...chunks: string[]): string[] {
	const decoder = new InputDecoder();
	return [...chunks.flatMap(chunk => decoder.feed(chunk)), ...decoder.flush()].map(show);
}

describe('reading keys', () => {
	const cases: [string, string, string[]][] = [
		['letters', 'ażó', ['text:ażó']],
		['Ctrl and a letter', '\x13', ['ctrl+s']],
		['Enter, Tab, Backspace', '\r\t\x7f', ['enter', 'tab', 'backspace']],
		['Enter pressed before the program started', '\n', ['enter']],
		["Ctrl+J after the terminal's answer", '\x1b[?62c\n', ['deviceAttributes', 'ctrl+j']],
		['Escape alone', '\x1b', ['escape']],
		['Alt and a letter', '\x1bz', ['alt+z']],
		['Alt and a capital letter', '\x1bZ', ['shift+alt+z']],
		['arrows', '\x1b[A\x1bOB', ['up', 'down']],
		['arrow with modifiers', '\x1b[1;6C', ['ctrl+shift+right']],
		['Alt and an arrow the old way', '\x1b\x1b[A', ['alt+up']],
		['PageDown and F6', '\x1b[6~\x1b[17~', ['pagedown', 'f6']],
		['Shift+Tab', '\x1b[Z', ['shift+tab']],
		['Ctrl+/', '\x1f', ['ctrl+/']],
		['kitty: Ctrl+Shift+[', '\x1b[91;6u', ['ctrl+shift+[']],
		['kitty: Ctrl+Shift+] with character variants', '\x1b[93:125;6u', ['ctrl+shift+]']],
		['kitty: Escape', '\x1b[27u', ['escape']],
		['kitty: releasing a key', '\x1b[97;5:3u', []],
		['xterm: Ctrl+Shift+[', '\x1b[27;6;123~', ['ctrl+shift+[']],
		['xterm: Ctrl+Shift+]', '\x1b[27;6;125~', ['ctrl+shift+]']],
		['answers from the terminal', '\x1b[?1u\x1b[?62;22c', ['extendedKeys', 'deviceAttributes']],
		['foreign sequences are skipped', '\x1b]11;rgb:1/2/3\x07\x1bP1$r0m\x1b\\a', ['text:a']],
		['mouse: click', '\x1b[<0;5;3M\x1b[<0;5;3m', ['left press 4,2', 'left release 4,2']],
		['mouse: dragging and a far column', '\x1b[<32;300;1M', ['left drag 299,0']],
		['mouse: right and middle button with modifiers', '\x1b[<6;1;1M\x1b[<25;1;1M', ['shift+right press 0,0', 'ctrl+alt+middle press 0,0']],
		['mouse: wheel', '\x1b[<64;1;2M\x1b[<65;1;2M\x1b[<67;1;2M', ['wheel 0,-1 0,1', 'wheel 0,1 0,1', 'wheel 1,0 0,1']],
		['mouse: movement without a button', '\x1b[<35;4;5M', ['hover 3,4']],
		['mouse: extra buttons', '\x1b[<128;4;4M', []],
		['mouse: incomplete and invalid numbers', '\x1b[<0;5M\x1b[<;;M\x1b[<0;0;0M\x1b[<0;1:2;3Ma', ['text:a']],
		['mouse: the old notation does not end up in the text', '\x1b[M $#\x1b[M#$#a', ['left press 3,2', 'left release 3,2', 'text:a']],
		['paste with codes inside', '\x1b[200~a\x1b[A\nb\x1b[201~c', ['paste:a\x1b[A\nb', 'text:c']],
	];
	for (const [name, input, expected] of cases) {
		it(name, () => assert.deepEqual(decode(input), expected));
		it(`${name}, one character at a time`, () =>
			assert.equal(
				decode(...Array.from(input))
					.join('')
					.replaceAll('text:', ''),
				expected.join('').replaceAll('text:', ''),
			));
	}

	it('the rest of a split code does not end up in the text', () => {
		const input = '\x1b[B'.repeat(50);
		for (let cut = 1; cut < 12; cut++) {
			assert.deepEqual(decode(input.slice(0, cut), input.slice(cut)), Array(50).fill('down'));
		}
	});
	it('an unfinished paste waits for its end', () => {
		const decoder = new InputDecoder();
		assert.deepEqual(decoder.feed('\x1b[200~abc'), []);
		assert.deepEqual(decoder.flush(), []);
		assert.deepEqual(decoder.feed('d\x1b[201~').map(show), ['paste:abcd']);
	});
});
