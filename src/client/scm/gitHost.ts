import type { GitHead } from '../../shared/protocol.js';
import type { IQuickInputService } from '../../upstream/quickInput.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';

/** What the Git actions need from the program window. */
export interface GitHost {
	readonly quickInput: IQuickInputService;
	/** Checks the current branch. When Git does not work, shows the view that says why. */
	requireHead(): Promise<GitHead | undefined>;
	ask(question: messages.Question): Promise<string | undefined>;
	notify(message: string): void;
	showStatus(message: string): void;
}

/** Returns the current branch if Git works and is not busy with something else. */
export async function startAction({ activity }: GitRepository, host: GitHost): Promise<GitHead | undefined> {
	if (activity) {
		host.showStatus(messages.ACTIVITIES[activity]);
		return undefined;
	}
	return host.requireHead();
}
