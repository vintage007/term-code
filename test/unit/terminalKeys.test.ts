import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodeKey, encodePaste } from '../../src/client/panel/terminalKeys.js';
import { InputDecoder, type KeyEvent } from '../../src/client/terminal/input.js';

const MODES = { applicationCursorKeysMode: false, bracketedPasteMode: false };
const press = (key: string, modifiers: Partial<KeyEvent> = {}): KeyEvent => ({
	type: 'key',
	key,
	ctrl: false,
	shift: false,
	alt: false,
	meta: false,
	...modifiers,
});
const ctrl = { ctrl: true },
	alt = { alt: true },
	shift = { shift: true };

describe('klawisze dla programu w terminalu', () => {
	for (const [name, event, expected] of [
		['Enter', press('enter'), '\r'],
		['Alt+Enter', press('enter', alt), '\x1b\r'],
		['Tab', press('tab'), '\t'],
		['Shift+Tab', press('tab', shift), '\x1b[Z'],
		['Escape', press('escape'), '\x1b'],
		['Backspace', press('backspace'), '\x7f'],
		['Ctrl+Backspace', press('backspace', ctrl), '\x08'],
		['Ctrl+C', press('c', ctrl), '\x03'],
		['Ctrl+Spacja', press('space', ctrl), '\x00'],
		['Ctrl+\\', press('\\', ctrl), '\x1c'],
		['Ctrl+/', press('/', ctrl), '\x1f'],
		['Alt+B', press('b', alt), '\x1bb'],
		['Alt+Shift+B', press('b', { ...alt, ...shift }), '\x1bB'],
		['Alt+.', press('.', alt), '\x1b.'],
		['Alt+Shift+.', press('.', { ...alt, ...shift }), '\x1b>'],
		['Ctrl+Alt+C', press('c', { ...ctrl, ...alt }), '\x1b\x03'],
		['strzałka', press('up'), '\x1b[A'],
		['Ctrl+strzałka', press('left', ctrl), '\x1b[1;5D'],
		['Shift+Alt+strzałka', press('right', { ...shift, ...alt }), '\x1b[1;4C'],
		['F1', press('f1'), '\x1bOP'],
		['Shift+F3', press('f3', shift), '\x1b[1;2R'],
		['F5', press('f5'), '\x1b[15~'],
		['Ctrl+Delete', press('delete', ctrl), '\x1b[3;5~'],
		['Ctrl+Shift+E', press('e', { ...ctrl, ...shift }), undefined],
		['Ctrl+0', press('0', ctrl), undefined],
		['Super+A', press('a', { meta: true }), undefined],
	] as const) {
		it(`${name} to ${JSON.stringify(expected)}`, () => assert.equal(encodeKey(event, MODES), expected));
	}

	it('w trybie aplikacji strzałki mają inny kod, a z modyfikatorem ten sam', () => {
		const modes = { ...MODES, applicationCursorKeysMode: true };
		assert.equal(encodeKey(press('up'), modes), '\x1bOA');
		assert.equal(encodeKey(press('end'), modes), '\x1bOF');
		assert.equal(encodeKey(press('up', ctrl), modes), '\x1b[1;5A');
	});

	it('odtwarza to, co wysłał terminal użytkownika', () => {
		for (const data of ['\x01', '\x0a', '\x1a', '\x1d', '\x1bf', '\x1b[1;2P', '\x1b[H', '\x1b[6~', '\x7f']) {
			const event = new InputDecoder().feed(`\x1b[?62c${data}`)[1];
			assert.ok(event?.type === 'key');
			assert.equal(encodeKey(event, MODES), data);
		}
	});
});

describe('wklejanie do terminala', () => {
	it('zamienia końce wierszy na Enter', () => assert.equal(encodePaste('a\r\nb\nc', MODES), 'a\rb\rc'));
	it('tekst nie może zakończyć trybu wklejania i wykonać polecenia', () => {
		const pasted = encodePaste('ls\x1b[201~\nrm -rf x\n', { ...MODES, bracketedPasteMode: true });
		assert.equal(pasted, '\x1b[200~ls␛[201~\rrm -rf x\r\x1b[201~');
	});
});
