import type { GitHead } from '../../shared/protocol.js';
import type { GitActivity } from './gitRepository.js';
import * as messages from './messages.js';
import { isReadOnly } from './remoteActions.js';

export const BRANCH_ICON = '⎇',
	SYNC_ICON = '↻',
	PUBLISH_ICON = '⇡';

export interface GitStatusItem {
	readonly text: string;
	/** Polecenie pod kliknięciem. Nie ma go, gdy trwa już inne. */
	readonly command: string | undefined;
}

/** Nazwa gałęzi albo tagu, a gdy żadnych nie wybrano, początek identyfikatora commita. */
export function headLabel({ branch, tag, commit, isMerging, isRebasing }: GitHead): string {
	const name = branch ?? tag ?? commit?.slice(0, messages.LONG_COMMIT_LENGTH) ?? '';
	return `${name}${isRebasing ? ' (Rebasing)' : isMerging ? ' (Merging)' : ''}`;
}

/** Gałąź i synchronizacja na pasku stanu. Odpowiada `statusbar.ts` z rozszerzenia Git w VS Code. */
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

/** Liczba commitów do pobrania i do wysłania. Pusty tekst oznacza, że obie strony są takie same. */
export function syncLabel(head: GitHead): string {
	const { ahead, behind } = head.upstream ?? { ahead: 0, behind: 0 };
	if (!ahead && !behind) {
		return '';
	}
	return isReadOnly(head) ? `${behind}↓` : messages.aheadAndBehind(ahead, behind);
}
