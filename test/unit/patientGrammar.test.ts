import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { IGrammar } from 'vscode-textmate';
import { withRetries } from '../../src/client/editor/patientGrammar.js';

describe('kolorowanie na wolnym serwerze', () => {
	/** Gramatyka, która przez podaną liczbę prób nie mieści się w limicie, a każda próba trwa `duration` ms. */
	const slowGrammar = (slowAttempts: number, duration = 500): { patient: IGrammar; attempts: () => number } => {
		let attempts = 0;
		const tokenizeLine2 = (): object => ({ stoppedEarly: ++attempts <= slowAttempts });
		return {
			patient: withRetries({ tokenizeLine2 } as unknown as IGrammar, () => attempts * duration),
			attempts: () => attempts,
		};
	};

	it('ponawia wiersz, który nie zmieścił się w limicie, i nie powtarza gotowego', () => {
		const { patient, attempts } = slowGrammar(2);
		assert.equal(patient.tokenizeLine2('const a = 1;', null, 500).stoppedEarly, false);
		assert.equal(attempts(), 3);
		patient.tokenizeLine2('const b = 1;', null, 500);
		assert.equal(attempts(), 4);
	});

	it('nie ponawia długiego wiersza, bo plik z takimi wierszami zatrzymywałby program', () => {
		const { patient, attempts } = slowGrammar(Infinity);
		assert.equal(patient.tokenizeLine2('['.repeat(18_000), null, 500).stoppedEarly, true);
		assert.equal(attempts(), 1);
	});

	it('nie ponawia wiersza, który zatrzymał program na dłużej niż cały zapas czasu', () => {
		const { patient, attempts } = slowGrammar(Infinity, 19_000);
		assert.equal(patient.tokenizeLine2('<a '.repeat(333), null, 500).stoppedEarly, true);
		assert.equal(attempts(), 1);
	});

	it('po wyczerpaniu zapasu daje każdemu wierszowi jedną próbę', () => {
		const { patient, attempts } = slowGrammar(Infinity);
		assert.equal(patient.tokenizeLine2('trudny', null, 500).stoppedEarly, true);
		assert.equal(attempts(), 20);
		patient.tokenizeLine2('trudny', null, 500);
		assert.equal(attempts(), 21);
	});
});
