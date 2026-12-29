import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colorCode, detectColorMode } from '../../src/client/terminal/color.js';
import { fit, Screen, type Row } from '../../src/client/terminal/screen.js';
import { cellWidth, ellipsize, sanitize, truncate } from '../../src/client/terminal/text.js';

const row = (text: string): Row => [{ text, fg: '#ffffff', bg: '#000000' }];

describe('szerokość tekstu', () => {
	for (const [text, width] of [
		['abc', 3],
		['zażółć', 6],
		['世界', 4],
		['🚀', 2],
		['👩‍💻', 2],
		['🇵🇱', 2],
		['⚠⚙', 2],
		['e\u0301', 1],
		['', 0],
	] as const) {
		it(`${JSON.stringify(text)} zajmuje ${width}`, () => assert.equal(cellWidth(text), width));
	}
	it('przycina bez dzielenia szerokich znaków', () => assert.equal(truncate('a世界', 4), 'a世'));
	it('oznacza skrócenie', () => assert.equal(ellipsize('abcdef', 4), 'abc…'));
});

describe('filtr znaków sterujących', () => {
	for (const [name, text] of [
		['czyszczenie ekranu', '\x1b[2J'],
		['OSC 52', '\x1b]52;c;x\x07'],
		['C1 CSI', '\x9b2J'],
		['nowa linia', 'a\r\nb'],
		['odwrócenie kierunku', 'a\u202egpj.exe'],
	] as const) {
		it(name, () => assert.doesNotMatch(sanitize(text), /[\x00-\x1f\x7f-\x9f\u202a-\u202e]/));
	}
	it('zwykły tekst zostaje bez zmian', () => assert.equal(sanitize('zażółć 世界'), 'zażółć 世界'));
});

describe('kolory', () => {
	it('szanuje NO_COLOR', () => assert.equal(detectColorMode({ NO_COLOR: '1', COLORTERM: 'truecolor' }), 'none'));
	it('w tmux nie zgaduje po programie', () =>
		assert.equal(detectColorMode({ TERM: 'tmux-256color', TERM_PROGRAM: 'iTerm.app', TMUX: 'x' }), '256'));
	it('konsola ma 16 kolorów', () => assert.equal(detectColorMode({ TERM: 'linux' }), '16'));
	it('koduje każdy tryb', () => {
		assert.equal(colorCode('#ff0000', 'fg', 'truecolor'), '38;2;255;0;0');
		assert.equal(colorCode('#ff0000', 'bg', '256'), '48;5;196');
		assert.equal(colorCode('#ff0000', 'fg', '16'), '91');
		assert.equal(colorCode('#ff0000', 'fg', 'none'), '');
	});
});

describe('ekran', () => {
	const text = (output: string): string => output.replace(/\x1b\[[?\d;]*[A-Za-z]/g, '');

	it('wysyła tylko zmienione komórki', () => {
		const screen = new Screen('256', 10, 2);
		screen.put(0, 0, row('abcdef'));
		assert.equal(text(screen.flush(undefined)), 'abcdef');
		screen.put(0, 0, row('abXdef'));
		assert.equal(text(screen.flush(undefined)), 'X');
		screen.put(0, 0, row('abXdef'));
		assert.equal(text(screen.flush(undefined)), '');
	});
	it('nie rysuje poza ekranem', () => {
		const screen = new Screen('256', 4, 1);
		screen.put(0, 0, row('abc世'));
		screen.put(0, 1, row('zzzz'));
		screen.put(0, -1, row('zzzz'));
		assert.equal(text(screen.flush(undefined)), 'abc');
	});
	it('nakładka na połowie szerokiego znaku usuwa cały znak', () => {
		const screen = new Screen('256', 6, 1);
		screen.put(0, 0, row('世界a'));
		screen.put(1, 0, row('X'));
		assert.equal(text(screen.flush(undefined)), ' X界a');
		screen.put(0, 0, row('世界a'));
		screen.put(2, 0, row('Y'));
		assert.equal(text(screen.flush(undefined)), '世Y ');
	});
	it('dopełnia wiersz do szerokości', () =>
		assert.equal(
			fit(row('世界'), 3, '#000000')
				.map(s => s.text)
				.join(''),
			'世 ',
		));
});
