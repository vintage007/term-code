import type { GitHead } from '../../shared/protocol.js';
import type { GitActivity } from './gitRepository.js';
import * as messages from './messages.js';
import { isReadOnly } from './remoteActions.js';

export const BRANCH_ICON = '⎇',
	SYNC_ICON = '↻',
	PUBLISH_ICON = '⇡';

export interface GitStatusItem {
	readonly text: string;
	/** The command under the click. There is none when another one is already running. */
	readonly command: string | undefined;
}

/** The name of a branch or tag, and when neither is chosen, the start of the commit identifier. */
export function headLabel({ branch, tag, commit, operation }: GitHead): string {
	const name = branch ?? tag ?? commit?.slice(0, messages.LONG_COMMIT_LENGTH) ?? '';
	return operation ? `${name} (${messages.OPERATIONS[operation]})` : name;
}

/** The branch and sync on the status bar. Corresponds to `statusbar.ts` from the Git extension in VS Code. */
export function gitStatusItems(head: GitHead, activity: GitActivity | undefined): GitStatusItem[] {
	const checkout: GitStatusItem = {
		text: `${BRANCH_ICON} ${activity === 'checkout' ? messages.ACTIVITIES.checkout : headLabel(head)}`,
		command: activity ? undefined : 'git.checkout',
	};
	return [checkout, ...syncItem(head, activity)];
}

function syncItem(head: GitHead, activity: GitActivity | undefined): GitStatusItem[] {
	if (activity === 'sync') {
		return [{ text: `${SYNC_ICON} ${messages.ACTIVITIES.sync}`, command: undefined }];
	}
	const { branch, commit, upstream, remotes } = head;
	if (!remotes.length || branch === undefined || !commit) {
		return [];
	}
	return upstream
		? [{ text: [SYNC_ICON, syncLabel(head)].filter(Boolean).join(' '), command: activity ? undefined : 'git.sync' }]
		: [{ text: `${PUBLISH_ICON} Publish`, command: activity ? undefined : 'git.publish' }];
}

/** The number of commits to pull and to push. Empty text means that both sides are the same. */
export function syncLabel(head: GitHead): string {
	const { ahead, behind } = head.upstream ?? { ahead: 0, behind: 0 };
	if (!ahead && !behind) {
		return '';
	}
	return isReadOnly(head) ? `${behind}↓` : messages.aheadAndBehind(ahead, behind);
}
