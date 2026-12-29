import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { InputDecoder, type InputEvent } from '../../src/client/terminal/input.js';

const show = (event: InputEvent): string =>
	event.type === 'key'
		? [event.ctrl && 'ctrl', event.shift && 'shift', event.alt && 'alt', event.meta && 'meta', event.key].filter(Boolean).join('+')
		: event.type === 'text' || event.type === 'paste'
			? `${event.type}:${event.text}`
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
