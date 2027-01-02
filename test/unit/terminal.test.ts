import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { ReadStream, WriteStream } from 'node:tty';
import { describe, it, mock } from 'node:test';
import type { InputEvent } from '../../src/client/terminal/input.js';
import { Terminal } from '../../src/client/terminal/terminal.js';

const DOWN = '\x1b[B';

/** What the program gets from chunks of input. A number is a break in milliseconds. */
function receive(...input: (string | number)[]): string[] {
	const stdin = Object.assign(new PassThrough(), { setRawMode: () => undefined }) as unknown as ReadStream,
		stdout = Object.assign(new PassThrough(), { columns: 80, rows: 24 }) as unknown as WriteStream,
		received: InputEvent[] = [];
	mock.timers.enable({ apis: ['setTimeout', 'setImmediate', 'Date'] });
	try {
		const terminal = new Terminal(stdin, stdout, {});
		terminal.onInput = events => received.push(...events);
		terminal.start();
		for (const part of input) {
			if (typeof part === 'string') {
				stdin.emit('data', part);
			} else {
				mock.timers.tick(part);
			}
		}
		// The limit ends in `setTimeout`, and then in `setImmediate`.
		mock.timers.tick(1000);
		mock.timers.tick(1);
		terminal.restore();
	} finally {
		mock.timers.reset();
	}
	return received.map(event =>
		event.type === 'key' ? `${event.alt ? 'alt+' : ''}${event.key}` : event.type === 'text' ? `text:${event.text}` : event.type,
	);
}

describe("the user's terminal", () => {
	it('silences the console while the program occupies the screen, and then restores it', () => {
		const written = mock.method(process.stderr, 'write', () => true),
			input = Object.assign(new PassThrough(), { setRawMode: () => undefined }) as unknown as ReadStream,
			output = Object.assign(new PassThrough(), { columns: 80, rows: 24 }) as unknown as WriteStream;
		try {
			const terminal = new Terminal(input, output, {});
			terminal.start();
			for (const method of ['error', 'warn', 'trace'] as const) {
				console[method]('\x1b]52;c;c2VrcmV0\x07');
			}
			assert.equal(written.mock.callCount(), 0);
			terminal.restore();
			console.error('awaria');
			assert.equal(written.mock.callCount(), 1, 'an error after exit is visible');
			terminal.restore();
			console.error('awaria');
			assert.equal(written.mock.callCount(), 2, 'restoring again changes nothing');
		} finally {
			written.mock.restore();
		}
	});

	// On macOS a burst of 700 arrows is always cut after ESC of the 682nd one. When the rest came late, `[B` was written to the file.
	for (const [name, chunks, expected] of [
		['a key cut after ESC', [`${DOWN}\x1b`, 200, `[B${DOWN}`], ['down', 'down', 'down']],
		['a key cut in the middle', [`${DOWN}\x1b[1;`, 200, '5C'], ['down', 'right']],
		['a paste cut at its beginning', [`${DOWN}\x1b[20`, 200, '0~[B\x1b[201~'], ['down', 'paste']],
		['Escape alone', ['\x1b', 60, '[B'], ['escape', 'text:[B']],
		['Escape right after another key', [`${DOWN}\x1b`, 200, 'j'], ['down', 'escape', 'text:j']],
		['Escape at the end of a burst', [`${DOWN}\x1b`], ['down', 'escape']],
		['Alt with a letter', ['\x1b', 10, 'j'], ['alt+j']],
	] as const) {
		it(`recognizes ${name}`, () => assert.deepEqual(receive(...chunks), expected));
	}
});
