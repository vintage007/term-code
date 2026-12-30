import headless from '@xterm/headless';
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { encodeMouse, type MouseModes } from '../../src/client/panel/terminalMouse.js';
import { TerminalSelection } from '../../src/client/panel/terminalSelection.js';
import { decodeMouse, type MouseEvent, type WheelEvent } from '../../src/client/terminal/mouse.js';

const decode = (...args: Parameters<typeof decodeMouse>): MouseEvent | WheelEvent => {
	const event = decodeMouse(...args);
	assert.ok(event && event.type !== 'hover');
	return event;
};

describe('mysz dla programu w terminalu', () => {
	const [PRESS, RELEASE, DRAG, WHEEL_UP, WHEEL_LEFT] = [
		decode(0, 3, 2, false),
		decode(2, 3, 2, true),
		decode(32 + 4, 3, 2, false),
		decode(64, 3, 2, false),
		decode(66, 3, 2, false),
	];
	const cases: [string, MouseModes, (string | undefined)[]][] = [
		['wyłączona', { tracking: 'none', isSgr: true }, [undefined, undefined, undefined, undefined, undefined]],
		['tylko naciśnięcia', { tracking: 'x10', isSgr: false }, ['\x1b[M #"', undefined, undefined, undefined, undefined]],
		['przyciski', { tracking: 'vt200', isSgr: true }, ['\x1b[<0;3;2M', '\x1b[<2;3;2m', undefined, '\x1b[<64;3;2M', undefined]],
		['przeciąganie', { tracking: 'drag', isSgr: true }, ['\x1b[<0;3;2M', '\x1b[<2;3;2m', '\x1b[<36;3;2M', '\x1b[<64;3;2M', undefined]],
		['stary zapis', { tracking: 'any', isSgr: false }, ['\x1b[M #"', '\x1b[M##"', '\x1b[MD#"', '\x1b[M`#"', undefined]],
	];
	for (const [name, modes, expected] of cases) {
		it(name, () =>
			assert.deepEqual(
				[PRESS, RELEASE, DRAG, WHEEL_UP, WHEEL_LEFT].map(event => encodeMouse(event, modes)),
				expected,
			),
		);
	}
	it('stary zapis pomija kolumny, których nie umie podać', () => {
		const far = decode(0, 200, 1, false);
		assert.equal(encodeMouse(far, { tracking: 'any', isSgr: false }), undefined);
		assert.equal(encodeMouse(far, { tracking: 'any', isSgr: true }), '\x1b[<0;200;1M');
	});
});

describe('zaznaczanie w terminalu', () => {
	const open = async (
		content: string,
		scrollback = 100,
	): Promise<{ selection: TerminalSelection; write: (data: string) => Promise<void> }> => {
		const emulator = new headless.Terminal({ cols: 10, rows: 4, scrollback, allowProposedApi: true });
		const write = (data: string): Promise<void> => new Promise(resolve => emulator.write(data, resolve));
		await write(content);
		return { selection: new TerminalSelection(emulator), write };
	};
	const drag = (selection: TerminalSelection, clicks: number, from: [number, number], to = from): string => {
		selection.start({ x: from[0], y: from[1] }, clicks);
		if (to !== from) {
			selection.extend({ x: to[0], y: to[1] });
		}
		return selection.text;
	};

	it('zaznacza znaki, słowa i wiersze', async () => {
		const { selection } = await open('raz dwa\r\n(trzy)\r\n字a b\r\n');
		assert.equal(drag(selection, 1, [4, 0]), '', 'samo kliknięcie niczego nie zaznacza');
		assert.equal(drag(selection, 1, [4, 0], [6, 0]), 'dwa', 'razem z ostatnią komórką');
		assert.equal(drag(selection, 1, [2, 1], [1, 0]), 'az dwa\n(tr', 'także od końca');
		assert.equal(drag(selection, 1, [1, 2], [2, 2]), '字a', 'szeroki znak w całości');
		assert.equal(drag(selection, 2, [5, 0]), 'dwa');
		assert.equal(drag(selection, 2, [0, 1]), '(', 'separator jest osobno');
		assert.equal(drag(selection, 2, [2, 1]), 'trzy');
		assert.equal(drag(selection, 2, [5, 0], [2, 1]), 'dwa\n(trzy');
		assert.equal(drag(selection, 3, [5, 0]), 'raz dwa');
		assert.equal(drag(selection, 1, [-5, -5], [99, 99]), 'raz dwa\n(trzy)\n字a b\n', 'poza ekranem liczy się krawędź');
	});

	it('łączy zawinięty wiersz', async () => {
		const { selection } = await open('aaa bbbbbbbbb ccc\r\n');
		assert.equal(drag(selection, 2, [0, 1]), 'bbbbbbbbb', 'słowo z dwóch wierszy');
		assert.equal(drag(selection, 3, [0, 0]), 'aaa bbbbbbbbb ccc');
	});

	it('zostaje na swoim tekście, gdy terminal przewija treść i usuwa stare wiersze', async () => {
		const { selection, write } = await open('a1\r\na2\r\na3\r\n', 2);
		assert.equal(drag(selection, 3, [0, 2]), 'a3');
		await write('b\r\nb\r\n');
		assert.equal(selection.text, 'a3');
		await write('b\r\n'.repeat(10));
		assert.equal(selection.range, undefined, 'po usunięciu tekstu znika');
		assert.equal(selection.text, '');
		selection.extend({ x: 0, y: 0 });
		assert.equal(selection.range, undefined);
	});

	it('zaznacza wszystko', async () => {
		const { selection } = await open(Array.from({ length: 6 }, (_, i) => `w${i}\r\n`).join(''));
		selection.selectAll();
		assert.equal(selection.text, 'w0\nw1\nw2\nw3\nw4\nw5');
		selection.clear();
		assert.equal(selection.text, '');
	});
});
