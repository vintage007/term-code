import type { GitHead } from '../../shared/protocol.js';
import type { IQuickInputService } from '../../upstream/quickInput.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';

/** To, czego działania Gita potrzebują od okna programu. */
export interface GitHost {
	readonly quickInput: IQuickInputService;
	/** Sprawdza bieżącą gałąź. Gdy Git nie działa, pokazuje widok, który mówi dlaczego. */
	requireHead(): Promise<GitHead | undefined>;
	ask(question: messages.Question): Promise<string | undefined>;
	notify(message: string): void;
	showStatus(message: string): void;
}

/** Zwraca bieżącą gałąź, o ile Git działa i nie robi właśnie czegoś innego. */
export async function startAction({ activity }: GitRepository, host: GitHost): Promise<GitHead | undefined> {
	if (activity) {
		host.showStatus(messages.ACTIVITIES[activity]);
		return undefined;
	}
	return host.requireHead();
}
