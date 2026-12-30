import type { IGrammar } from 'vscode-textmate';

/** Dłuższy wiersz przekracza limit sam z siebie, więc powtórka tylko zatrzymałaby program na dłużej. */
const MAX_RETRIED_LINE_LENGTH = 1_000;
/**
 * Łączny czas prób, które nie zmieściły się w limicie, osobno dla każdej gramatyki. Po jego wyczerpaniu powtórek nie ma.
 * Przy 10% procesora największa gramatyka, C++, potrzebuje około 7 s. Celowo trudny wiersz potrafi zużyć całość w jednej próbie.
 */
const RETRY_BUDGET_MS = 10_000;

/**
 * VS Code daje na pokolorowanie wiersza 500 ms i nie próbuje drugi raz. Pierwsze wiersze przygotowują też gramatykę,
 * więc na wolnym lub zajętym serwerze zostawały bez kolorów. To, co już przygotowane, zostaje, więc powtórka zdąży.
 */
export function withRetries(grammar: IGrammar, now = (): number => performance.now()): IGrammar {
	let budget = RETRY_BUDGET_MS;
	return {
		tokenizeLine: (line, state, timeLimit) => grammar.tokenizeLine(line, state, timeLimit),
		tokenizeLine2: (line, state, timeLimit) => {
			for (;;) {
				const start = now(),
					result = grammar.tokenizeLine2(line, state, timeLimit);
				if (!result.stoppedEarly || line.length > MAX_RETRIED_LINE_LENGTH) {
					return result;
				}
				budget -= now() - start;
				if (budget <= 0) {
					return result;
				}
			}
		},
	};
}
