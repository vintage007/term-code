import type { IGrammar } from 'vscode-textmate';

/** A longer line exceeds the limit by itself, so a retry would only hold up the program for longer. */
const MAX_RETRIED_LINE_LENGTH = 1_000;
/**
 * The total time of attempts that did not fit in the limit, separately for each grammar. Once it is used up, there are no retries. At 10%
 * of a processor the largest grammar, C++, needs about 7 s. A deliberately difficult line can use all of it in one attempt.
 */
const RETRY_BUDGET_MS = 10_000;

/**
 * VS Code gives a line 500 ms for highlighting and does not try again. The first lines also prepare the grammar, so on a slow or busy
 * server they stayed without colors. What has been prepared stays, so a retry makes it in time.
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
