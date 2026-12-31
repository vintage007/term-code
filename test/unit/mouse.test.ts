import assert from 'node:assert/strict';
import { beforeEach, describe, it, mock } from 'node:test';
import {
	ClickCounter,
	decodeMouse,
	MouseDispatcher,
	type MouseEvent,
	type MouseHit,
	type MouseTarget,
	type Point,
} from '../../src/client/terminal/mouse.js';
import { Screen } from '../../src/client/terminal/screen.js';

const event = (action: MouseEvent['action'], x: number, y: number, button: MouseEvent['button'] = 'left'): MouseEvent => ({
	type: 'mouse',
	action,
	button,
	clicks: 1,
	x,
	y,
	shift: false,
	alt: false,
	ctrl: false,
});
const span = (text: string, target?: MouseTarget): { text: string; fg: string; bg: string; target?: MouseTarget } => ({
	text,
	fg: '#ffffff',
	bg: '#000000',
	...(target ? { target } : {}),
});

describe('counting clicks', () => {
	const clicks = (...presses: [x: number, time: number, button?: MouseEvent['button']][]): number[] => {
		const counter = new ClickCounter();
		return presses.map(([x, time, button]) => counter.count(event('press', x, 0, button), time).clicks);
	};
	const cases: [string, Parameters<typeof clicks>, number[]][] = [
		['fast clicks at one place', [[1, 0], [1, 300], [1, 600], [1, 900]], [1, 2, 3, 4]],
		['after a pause starts counting anew', [[1, 0], [1, 401]], [1, 1]],
		['at another place starts counting anew', [[1, 0], [2, 100]], [1, 1]],
		['with another button starts counting anew', [[1, 0], [1, 100, 'right']], [1, 1]],
	]; // prettier-ignore
	for (const [name, presses, expected] of cases) {
		it(name, () => assert.deepEqual(clicks(...presses), expected));
	}
	it('movement and release belong to the last click', () => {
		const counter = new ClickCounter();
		counter.count(event('press', 1, 0), 0);
		counter.count(event('press', 1, 0), 10);
		assert.equal(counter.count(event('drag', 9, 9), 1000).clicks, 2);
	});
});

describe('places on the screen', () => {
	const target = {},
		covering = {};
	let screen: Screen;
	beforeEach(() => (screen = new Screen('none', 10, 3)));

	it('gives the place and its corner from the last frame', () => {
		screen.put(2, 1, [span('ab', target), span('c')]);
		screen.put(2, 2, [span('字', target)]);
		assert.equal(screen.targetAt({ x: 2, y: 1 }), undefined, 'the frame is not visible yet');
		screen.flush(undefined);
		const origin = { x: 2, y: 1 };
		assert.deepEqual(screen.targetAt({ x: 3, y: 1 }), { target, origin });
		assert.deepEqual(screen.targetAt({ x: 3, y: 2 }), { target, origin }, 'the second half of a wide character');
		assert.equal(screen.targetAt({ x: 4, y: 1 }), undefined);
		assert.equal(screen.targetAt({ x: 99, y: 99 }), undefined, 'outside the screen');
	});

	it('an overlay covers a place but does not change its corner', () => {
		screen.put(0, 0, [span('abcdef', target)]);
		screen.put(0, 0, [span('xy', covering), span('z')]);
		screen.flush(undefined);
		assert.equal(screen.targetAt({ x: 0, y: 0 })?.target, covering);
		assert.equal(screen.targetAt({ x: 2, y: 0 }), undefined, 'an overlay without a place covers too');
		assert.deepEqual(screen.targetAt({ x: 4, y: 0 })?.origin, { x: 0, y: 0 });
	});

	it('after a resize there are no places until the next frame', () => {
		screen.put(0, 0, [span('abc', target)]);
		screen.flush(undefined);
		screen.resize(5, 3);
		assert.equal(screen.targetAt({ x: 0, y: 0 }), undefined);
	});
});

describe('directing mouse events', () => {
	let log: string[], hits: (point: Point) => MouseHit | undefined, dispatcher: MouseDispatcher, repeats: number;
	const target = (name: string, isOutside = false): MouseTarget => ({
		press: ({ x, y, button }) => log.push(`${name} press ${button} ${x},${y}`),
		click: () => log.push(`${name} click`),
		drag: ({ x, y }) => {
			log.push(`${name} drag ${x},${y}`);
			return isOutside;
		},
		release: () => log.push(`${name} release`),
	});

	beforeEach(() => {
		log = [];
		const left = { target: target('a'), origin: { x: 1, y: 1 } },
			right = { target: target('b'), origin: { x: 5, y: 1 } };
		hits = ({ x }) => (x < 5 ? left : x < 9 ? right : undefined);
		repeats = 0;
		dispatcher = new MouseDispatcher(
			point => hits(point),
			() => repeats++,
		);
	});

	it('a click is a press and a release at the same place', () => {
		dispatcher.handle(event('press', 2, 1));
		dispatcher.handle(event('release', 3, 1));
		assert.deepEqual(log, ['a press left 1,0', 'a release', 'a click']);
	});

	it('a place drawn anew is still the same one', () => {
		dispatcher.handle(event('press', 2, 1));
		hits = () => ({ target: target('nowe'), origin: { x: 1, y: 1 } });
		dispatcher.handle(event('release', 2, 1));
		assert.equal(log.at(-1), 'a click', 'what was pressed works');
	});

	it('the place where a drag started gets the movement and the release', () => {
		dispatcher.handle(event('press', 2, 1));
		dispatcher.handle(event('drag', 7, 0));
		dispatcher.handle(event('release', 7, 0));
		assert.deepEqual(log.slice(1), ['a drag 6,-1', 'a release'], 'without a click');
	});

	it('during a drag gives the place under the pointer', () => {
		const over: (MouseTarget | undefined)[] = [],
			source: MouseTarget = { drag: (_, place) => (over.push(place), false) },
			other = target('b');
		hits = ({ x }) => (x < 9 ? { target: x < 5 ? source : other, origin: { x: 0, y: 0 } } : undefined);
		dispatcher.handle(event('press', 0, 0));
		assert.equal(dispatcher.pressedTarget, source);
		for (const x of [1, 5, 9]) {
			dispatcher.handle(event('drag', x, 0));
		}
		assert.deepEqual(over, [source, other, undefined]);
		dispatcher.handle(event('release', 9, 0));
		assert.equal(dispatcher.pressedTarget, undefined);
	});

	it('the right button does not click, and releasing another button ends nothing', () => {
		dispatcher.handle(event('press', 2, 1, 'right'));
		dispatcher.handle(event('release', 2, 1, 'left'));
		dispatcher.handle(event('release', 2, 1, 'right'));
		assert.deepEqual(log, ['a press right 1,0', 'a release']);
	});

	it('without a place nothing happens', () => {
		for (const action of ['press', 'drag', 'release'] as const) {
			dispatcher.handle(event(action, 10, 1));
		}
		assert.deepEqual(log, []);
	});

	it('past the edge repeats the drag until the next event', () => {
		mock.timers.enable({ apis: ['setTimeout'] });
		try {
			hits = () => ({ target: target('a', true), origin: { x: 0, y: 0 } });
			dispatcher.handle(event('press', 0, 0));
			dispatcher.handle(event('drag', 0, 5));
			mock.timers.tick(50);
			mock.timers.tick(50);
			assert.deepEqual(log.slice(1), Array(3).fill('a drag 0,5'));
			assert.equal(repeats, 2, 'every repetition refreshes the screen');
			dispatcher.handle(event('release', 0, 5));
			mock.timers.tick(500);
			assert.equal(log.filter(line => line.includes('drag')).length, 3);
			dispatcher.handle(event('press', 0, 0));
			dispatcher.handle(event('drag', 0, 5));
			dispatcher.cancel();
			mock.timers.tick(500);
			assert.equal(log.filter(line => line.includes('drag')).length, 4, 'a key ends it too');
		} finally {
			mock.timers.reset();
		}
	});
});

describe('mouse code', () => {
	it('rejects numbers out of range', () => {
		for (const [code, x, y] of [
			[NaN, 1, 1],
			[-1, 1, 1],
			[0, 0, 1],
			[0, 1, Infinity],
			[0, 1.5, 1],
			[1e9, 1, 1],
		] as const) {
			// prettier-ignore
			assert.equal(decodeMouse(code, x, y, false), undefined, `${code} ${x} ${y}`);
		}
	});
});
