import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IGrammar } from 'vscode-textmate';
import { withRetries } from '../../src/client/editor/patientGrammar.js';

describe('highlighting on a slow server', () => {
	/** A grammar that does not fit in the limit for the given number of attempts, each lasting `duration` ms. */
	const slowGrammar = (slowAttempts: number, duration = 500): { patient: IGrammar; attempts: () => number } => {
		let attempts = 0;
		const tokenizeLine2 = (): object => ({ stoppedEarly: ++attempts <= slowAttempts });
		return {
			patient: withRetries({ tokenizeLine2 } as unknown as IGrammar, () => attempts * duration),
			attempts: () => attempts,
		};
	};

	it('retries a line that did not fit in the limit and does not repeat a finished one', () => {
		const { patient, attempts } = slowGrammar(2);
		assert.equal(patient.tokenizeLine2('const a = 1;', null, 500).stoppedEarly, false);
		assert.equal(attempts(), 3);
		patient.tokenizeLine2('const b = 1;', null, 500);
		assert.equal(attempts(), 4);
	});

	it('does not retry a long line, because a file with such lines would hold up the program', () => {
		const { patient, attempts } = slowGrammar(Infinity);
		assert.equal(patient.tokenizeLine2('['.repeat(18_000), null, 500).stoppedEarly, true);
		assert.equal(attempts(), 1);
	});

	it('does not retry a line that held up the program for longer than the whole time budget', () => {
		const { patient, attempts } = slowGrammar(Infinity, 19_000);
		assert.equal(patient.tokenizeLine2('<a '.repeat(333), null, 500).stoppedEarly, true);
		assert.equal(attempts(), 1);
	});

	it('after the budget is used up gives every line one attempt', () => {
		const { patient, attempts } = slowGrammar(Infinity);
		assert.equal(patient.tokenizeLine2('trudny', null, 500).stoppedEarly, true);
		assert.equal(attempts(), 20);
		patient.tokenizeLine2('trudny', null, 500);
		assert.equal(attempts(), 21);
	});
});
