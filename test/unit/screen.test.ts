import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { colorCode, detectColorMode } from '../../src/client/terminal/color.js';
import { fit, Screen, type Row } from '../../src/client/terminal/screen.js';
import { cellWidth, ellipsize, sanitize, truncate } from '../../src/client/terminal/text.js';

const row = (text: string): Row => [{ text, fg: '#ffffff', bg: '#000000' }];

describe('text width', () => {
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
		it(`${JSON.stringify(text)} takes ${width}`, () => assert.equal(cellWidth(text), width));
	}
	it('trims without splitting wide characters', () => assert.equal(truncate('a世界', 4), 'a世'));
	it('marks the shortening', () => assert.equal(ellipsize('abcdef', 4), 'abc…'));
});

describe('control character filter', () => {
	for (const [name, text] of [
		['clearing the screen', '\x1b[2J'],
		['OSC 52', '\x1b]52;c;x\x07'],
		['C1 CSI', '\x9b2J'],
		['new line', 'a\r\nb'],
		['direction reversal', 'a\u202egpj.exe'],
	] as const) {
		it(name, () => assert.doesNotMatch(sanitize(text), /[\x00-\x1f\x7f-\x9f\u202a-\u202e]/));
	}
	it('ordinary text stays unchanged', () => assert.equal(sanitize('zażółć 世界'), 'zażółć 世界'));
});

describe('colors', () => {
	it('respects NO_COLOR', () => assert.equal(detectColorMode({ NO_COLOR: '1', COLORTERM: 'truecolor' }), 'none'));
	it('in tmux does not guess by the program', () =>
		assert.equal(detectColorMode({ TERM: 'tmux-256color', TERM_PROGRAM: 'iTerm.app', TMUX: 'x' }), '256'));
	it('the console has 16 colors', () => assert.equal(detectColorMode({ TERM: 'linux' }), '16'));
	it('encodes every mode', () => {
		assert.equal(colorCode('#ff0000', 'fg', 'truecolor'), '38;2;255;0;0');
		assert.equal(colorCode('#ff0000', 'bg', '256'), '48;5;196');
		assert.equal(colorCode('#ff0000', 'fg', '16'), '91');
		assert.equal(colorCode('#ff0000', 'fg', 'none'), '');
	});
});

describe('screen', () => {
	const text = (output: string): string => output.replace(/\x1b\[[?\d;]*[A-Za-z]/g, '');

	it('sends only changed cells', () => {
		const screen = new Screen('256', 10, 2);
		screen.put(0, 0, row('abcdef'));
		assert.equal(text(screen.flush(undefined)), 'abcdef');
		screen.put(0, 0, row('abXdef'));
		assert.equal(text(screen.flush(undefined)), 'X');
		screen.put(0, 0, row('abXdef'));
		assert.equal(text(screen.flush(undefined)), '');
	});
	it('does not draw outside the screen', () => {
		const screen = new Screen('256', 4, 1);
		screen.put(0, 0, row('abc世'));
		screen.put(0, 1, row('zzzz'));
		screen.put(0, -1, row('zzzz'));
		assert.equal(text(screen.flush(undefined)), 'abc');
	});
	it('an overlay on half of a wide character removes the whole character', () => {
		const screen = new Screen('256', 6, 1);
		screen.put(0, 0, row('世界a'));
		screen.put(1, 0, row('X'));
		assert.equal(text(screen.flush(undefined)), ' X界a');
		screen.put(0, 0, row('世界a'));
		screen.put(2, 0, row('Y'));
		assert.equal(text(screen.flush(undefined)), '世Y ');
	});
	it('pads a line to the width', () =>
		assert.equal(
			fit(row('世界'), 3, '#000000')
				.map(s => s.text)
				.join(''),
			'世 ',
		));
});
