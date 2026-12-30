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

describe('odczyt klawiszy', () => {
	const cases: [string, string, string[]][] = [
		['litery', 'ażó', ['text:ażó']],
		['Ctrl i litera', '\x13', ['ctrl+s']],
		['Enter, Tab, Backspace', '\r\t\x7f', ['enter', 'tab', 'backspace']],
		['Enter wciśnięty przed startem programu', '\n', ['enter']],
		['Ctrl+J po odpowiedzi terminala', '\x1b[?62c\n', ['deviceAttributes', 'ctrl+j']],
		['sam Escape', '\x1b', ['escape']],
		['Alt i litera', '\x1bz', ['alt+z']],
		['Alt i wielka litera', '\x1bZ', ['shift+alt+z']],
		['strzałki', '\x1b[A\x1bOB', ['up', 'down']],
		['strzałka z modyfikatorami', '\x1b[1;6C', ['ctrl+shift+right']],
		['Alt i strzałka po staremu', '\x1b\x1b[A', ['alt+up']],
		['PageDown i F6', '\x1b[6~\x1b[17~', ['pagedown', 'f6']],
		['Shift+Tab', '\x1b[Z', ['shift+tab']],
		['Ctrl+/', '\x1f', ['ctrl+/']],
		['kitty: Ctrl+Shift+[', '\x1b[91;6u', ['ctrl+shift+[']],
		['kitty: Ctrl+Shift+] z wariantami znaku', '\x1b[93:125;6u', ['ctrl+shift+]']],
		['kitty: Escape', '\x1b[27u', ['escape']],
		['kitty: puszczenie klawisza', '\x1b[97;5:3u', []],
		['xterm: Ctrl+Shift+[', '\x1b[27;6;123~', ['ctrl+shift+[']],
		['xterm: Ctrl+Shift+]', '\x1b[27;6;125~', ['ctrl+shift+]']],
		['odpowiedzi terminala', '\x1b[?1u\x1b[?62;22c', ['extendedKeys', 'deviceAttributes']],
		['obce ciągi są pomijane', '\x1b]11;rgb:1/2/3\x07\x1bP1$r0m\x1b\\a', ['text:a']],
		['mysz: kliknięcie', '\x1b[<0;5;3M\x1b[<0;5;3m', ['left press 4,2', 'left release 4,2']],
		['mysz: przeciąganie i daleka kolumna', '\x1b[<32;300;1M', ['left drag 299,0']],
		[
			'mysz: prawy i środkowy przycisk z modyfikatorami',
			'\x1b[<6;1;1M\x1b[<25;1;1M',
			['shift+right press 0,0', 'ctrl+alt+middle press 0,0'],
		],
		['mysz: kółko', '\x1b[<64;1;2M\x1b[<65;1;2M\x1b[<67;1;2M', ['wheel 0,-1 0,1', 'wheel 0,1 0,1', 'wheel 1,0 0,1']],
		['mysz: ruch bez przycisku', '\x1b[<35;4;5M', ['hover 3,4']],
		['mysz: przyciski dodatkowe', '\x1b[<128;4;4M', []],
		['mysz: niepełne i błędne liczby', '\x1b[<0;5M\x1b[<;;M\x1b[<0;0;0M\x1b[<0;1:2;3Ma', ['text:a']],
		['mysz: stary zapis nie trafia do tekstu', '\x1b[M $#\x1b[M#$#a', ['left press 3,2', 'left release 3,2', 'text:a']],
		['wklejenie z kodami w środku', '\x1b[200~a\x1b[A\nb\x1b[201~c', ['paste:a\x1b[A\nb', 'text:c']],
	];
	for (const [name, input, expected] of cases) {
		it(name, () => assert.deepEqual(decode(input), expected));
		it(`${name}, po jednym znaku`, () =>
			assert.equal(
				decode(...Array.from(input))
					.join('')
					.replaceAll('text:', ''),
				expected.join('').replaceAll('text:', ''),
			));
	}

	it('reszta podzielonego kodu nie trafia do tekstu', () => {
		const input = '\x1b[B'.repeat(50);
		for (let cut = 1; cut < 12; cut++) {
			assert.deepEqual(decode(input.slice(0, cut), input.slice(cut)), Array(50).fill('down'));
		}
	});
	it('niedokończone wklejenie czeka na koniec', () => {
		const decoder = new InputDecoder();
		assert.deepEqual(decoder.feed('\x1b[200~abc'), []);
		assert.deepEqual(decoder.flush(), []);
		assert.deepEqual(decoder.feed('d\x1b[201~').map(show), ['paste:abcd']);
	});
});
