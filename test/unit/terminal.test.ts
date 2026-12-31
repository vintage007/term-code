import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { ReadStream, WriteStream } from 'node:tty';
import { describe, it, mock } from 'node:test';
import { Terminal } from '../../src/client/terminal/terminal.js';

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
});
