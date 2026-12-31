import type { GitChange, GitCommit, GitFileChange, GitOperation } from '../../shared/protocol.js';

/** Texts from the Git extension in VS Code (`commands.ts`), unless a comment says otherwise. */
export interface Question {
	readonly message: string;
	readonly detail: string;
	/** Answers that do something. The last button is always `Cancel`. */
	readonly answers: readonly string[];
}

export const CANCEL = 'Cancel',
	YES = 'Yes',
	DELETE_FILE = 'Delete File',
	DISCARD_TRACKED = 'Discard Tracked Files',
	SAVE_AND_COMMIT = 'Save All & Commit Changes',
	COMMIT = 'Commit Changes',
	OK = 'OK',
	OK_NEVER_AGAIN = "OK, Don't Show Again",
	STASH = 'Stash & Checkout',
	// Shorter than in VS Code ("Migrate Changes"), so that all buttons fit in the window.
	MIGRATE = 'Migrate',
	FORCE_CHECKOUT = 'Force Checkout',
	MERGE = 'Merge',
	REBASE = 'Rebase';
const IRREVERSIBLE = 'This is IRREVERSIBLE!';

export const NO_CHANGES = 'There are no changes to commit.';
export const NO_MESSAGE = 'Please provide a commit message';
export const tooManyChanges = (count: number): string => `There are too many changes. Only the first ${count} are listed.`;

export const nameOf = ({ path }: GitFileChange): string => path.slice(path.lastIndexOf('/') + 1);
const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** Discarding changes: untracked files disappear from the disk, and the others go back to their previous version. */
export function discardQuestion(tracked: readonly GitChange[], untracked: readonly GitChange[]): Question {
	const count = tracked.length + untracked.length;
	if (tracked.length && untracked.length) {
		return {
			message: `${deleteMessage(untracked)} ${discardMessage(tracked)}`,
			detail: `${IRREVERSIBLE} Your current working set will be FOREVER LOST if you proceed.`,
			// Shorter than in VS Code, so that all buttons fit in the window.
			answers: [DISCARD_TRACKED, `Discard All ${count} Files`],
		};
	}
	if (untracked.length) {
		return {
			message: deleteMessage(untracked),
			detail: `${IRREVERSIBLE} ${plural(count, 'This file', 'These files')} will be FOREVER LOST if you proceed.`,
			answers: [plural(count, DELETE_FILE, `Delete All ${count} Files`)],
		};
	}
	if (tracked.every(({ type }) => type === 'deleted')) {
		return {
			message: `Are you sure you want to restore ${plural(count, `'${nameOf(tracked[0]!)}'`, `ALL ${count} files`)}?`,
			detail: '',
			answers: [plural(count, 'Restore File', `Restore All ${count} Files`)],
		};
	}
	return {
		message: discardMessage(tracked),
		// VS Code warns only when there are several files, although a single one cannot be recovered either.
		detail: `${IRREVERSIBLE} Your changes will be FOREVER LOST if you proceed.`,
		answers: [plural(count, 'Discard File', `Discard All ${count} Files`)],
	};
}

const deleteMessage = (untracked: readonly GitChange[]): string =>
	`Are you sure you want to DELETE the ${plural(untracked.length, `following untracked file: '${nameOf(untracked[0]!)}'`, `${untracked.length} untracked files`)}?`;
const discardMessage = (tracked: readonly GitChange[]): string =>
	`Are you sure you want to discard ${plural(tracked.length, `changes in '${nameOf(tracked[0]!)}'`, `ALL changes in ${tracked.length} files`)}?`;

export const stageConflictsQuestion = (unresolved: readonly GitChange[]): Question => ({
	message: `Are you sure you want to stage ${plural(unresolved.length, `'${nameOf(unresolved[0]!)}'`, `${unresolved.length} files`)} with merge conflicts?`,
	detail: '',
	answers: [YES],
});

/** One side deleted the file, and the other changed it. */
export function deletionQuestion(change: GitChange): Question {
	const isTheirs = change.type === 'deletedByThem';
	return {
		message: `File '${nameOf(change)}' was deleted by ${isTheirs ? 'them' : 'us'} and modified by ${isTheirs ? 'us' : 'them'}.`,
		detail: 'What would you like to do?',
		answers: [`Keep ${isTheirs ? 'Our' : 'Their'} Version`, DELETE_FILE],
	};
}

export const unsavedQuestion = (names: readonly string[]): Question => ({
	message: plural(
		names.length,
		`The following file has unsaved changes which won't be included in the commit if you proceed: ${names[0]}.`,
		`There are ${names.length} unsaved files.`,
	),
	detail: `Would you like to save ${plural(names.length, 'it', 'them')} before committing?`,
	answers: [SAVE_AND_COMMIT, COMMIT],
});

export const COMMIT_ALL_QUESTION: Question = {
	message: 'There are no staged changes to commit.',
	detail: 'Would you like to stage all your changes and commit them directly?',
	answers: [YES],
};

/** VS Code skips unstaged changes without asking, so the commit could stay the same. */
export const MESSAGE_ONLY = 'Change Message Only';
export const amendAllQuestion = (hasMessage: boolean): Question => ({
	message: COMMIT_ALL_QUESTION.message,
	detail: 'Would you like to stage all your changes and add them to the last commit?',
	answers: hasMessage ? [YES, MESSAGE_ONLY] : [YES],
});

/** How many characters of a commit identifier the lists and the status bar show, as in VS Code. */
export const SHORT_COMMIT_LENGTH = 7,
	LONG_COMMIT_LENGTH = 8;

export const tooManyRefs = (count: number): string => `There are too many branches and tags. Only the latest ${count} are listed.`;
export const NO_REFS = 'There are no matching branches or tags.';
/** The first line of a commit message. */
export const subjectOf = (message: string): string => message.split('\n', 1)[0]!.trim();
export const shortId = (id: string): string => id.slice(0, SHORT_COMMIT_LENGTH);

export const aheadAndBehind = (ahead: number, behind: number): string => `${behind}↓ ${ahead}↑`;

export const BRANCH_NAME_PROMPT = 'Please provide a new branch name';
export const branchExists = (name: string): string => `Branch "${name}" already exists`;
export const changedBranchName = (name: string): string => `The new branch will be "${name}"`;

/** The details are ours: VS Code does not explain what the buttons do. */
export const BLOCKED_CHECKOUT_QUESTION: Question = {
	message: 'Your local changes would be overwritten by checkout.',
	detail: `"${STASH}" puts them away for later, "${MIGRATE}" takes them to the other branch, "${FORCE_CHECKOUT}" discards them.`,
	answers: [STASH, MIGRATE, FORCE_CHECKOUT],
};
/** VS Code first discards all changes in the repository and asks about each kind of them separately. */
export const FORCE_CHECKOUT_QUESTION: Question = {
	message: 'Are you sure you want to discard your local changes?',
	detail: `${IRREVERSIBLE} Your current working set will be FOREVER LOST if you proceed.`,
	answers: ['Discard Changes'],
};
/** In VS Code stashed changes are visible on a list, which does not exist here yet. */
export const STASHED = 'Your changes were stashed. To bring them back, run "Git: Pop Latest Stash".';

export const TAG_NAME_PROMPT = 'Please provide a tag name',
	TAG_MESSAGE_PROMPT = 'Please provide a message to annotate the tag',
	COMMIT_HASH_PROMPT = 'Please provide the commit hash';
export const tagExists = (name: string): string => `Tag "${name}" already exists`;
export const changedTagName = (name: string): string => `The new tag will be "${name}"`;

export const deleteUnmergedQuestion = (name: string): Question => ({
	message: `The branch "${name}" is not fully merged. Delete anyway?`,
	detail: '',
	answers: ['Delete Branch'],
});

export const NO_REMOTES_TO_FETCH = 'This repository has no remotes configured to fetch from.',
	NO_REMOTES_TO_PULL = 'Your repository has no remotes configured to pull from.',
	NO_REMOTES_TO_PUSH = 'Your repository has no remotes configured to push to.',
	NO_REMOTES_TO_PUBLISH = 'Your repository has no remotes configured to publish to.',
	NO_BRANCH_TO_PUSH = 'Please check out a branch to push to a remote.';
/** VS Code shows a Git message here with commands to type in the terminal. */
export const notConnected = (branch: string | undefined): string =>
	branch === undefined ? 'Please check out a branch to pull into.' : `The branch "${branch}" has no remote branch to pull from.`;

export const publishQuestion = (branch: string): Question => ({
	message: `The branch "${branch}" has no remote branch. Would you like to publish this branch?`,
	detail: '',
	answers: [OK],
});
/** Without "Don't Ask Again" from VS Code: the replaced commits disappear from the server, so the approval holds for one time. */
export const forcePushQuestion = (upstream: string): Question => ({
	message: `You are about to force push your changes to "${upstream}", this can be destructive and could inadvertently overwrite changes made by others.`,
	detail: 'Are you sure to continue?',
	answers: [OK],
});
export const syncQuestion = (upstream: string): Question => ({
	message: `This action will pull and push commits from and to "${upstream}".`,
	detail: '',
	answers: [OK, OK_NEVER_AGAIN],
});
export const rebasedQuestion = (branch: string): Question => ({
	message: `It looks like the current branch "${branch}" might have been rebased. Are you sure you still want to pull into it?`,
	detail: '',
	answers: ['Pull'],
});
/** VS Code ends here with a Git error that tells the user to change its settings. */
export const divergedQuestion = (branch: string, upstream: string): Question => ({
	message: `Both "${branch}" and "${upstream}" have new commits. How would you like to combine them?`,
	detail: `"${MERGE}" adds a merge commit. "${REBASE}" moves your commits on top of the remote ones.`,
	answers: [MERGE, REBASE],
});

/** The text next to the branch when a conflict holds up an operation. */
export const OPERATIONS: Readonly<Record<GitOperation, string>> = {
	merge: 'Merging',
	rebase: 'Rebasing',
	cherryPick: 'Cherry-picking',
	revert: 'Reverting',
};
const OPERATION_NAMES: Readonly<Record<GitOperation, string>> = {
	merge: 'merge',
	rebase: 'rebase',
	cherryPick: 'cherry pick',
	revert: 'revert',
};
export const noOperation = (operation: GitOperation): string => `There is no ${OPERATION_NAMES[operation]} in progress.`;
export const finishFirst = (operation: GitOperation): string => `Finish or abort the ${OPERATION_NAMES[operation]} first.`;

/** VS Code asks only when undoing. Reverting and copying end there with a Git error. */
export const UNDO_MERGE_QUESTION: Question = {
	message: 'The last commit was a merge commit. Are you sure you want to undo it?',
	detail: '',
	answers: ['Undo merge commit'],
};
export const copyMergeQuestion = (action: 'Revert' | 'Cherry Pick'): Question => ({
	message: 'This is a merge commit.',
	detail:
		action === 'Revert'
			? 'Would you like to revert all the changes that it brought into the branch?'
			: 'Would you like to apply all the changes that it brought into its branch as one commit?',
	answers: [action],
});

/** VS Code does not have this command, so the question is ours. */
export const KEEP_CHANGES = 'Keep Changes';
export const resetQuestion = (branch: string | undefined, commit: string): Question => ({
	message: `Reset ${branch === undefined ? 'HEAD' : `"${branch}"`} to ${commit}?`,
	detail: `Newer commits will disappear from the branch. "${KEEP_CHANGES}" leaves their changes in your files, staged. "Discard Changes" removes them.`,
	answers: [KEEP_CHANGES, 'Discard Changes'],
});
/** The description of a commit in questions and on the status bar. */
export const describeCommit = ({ id, message }: Pick<GitCommit, 'id' | 'message'>): string =>
	[shortId(id), subjectOf(message)].filter(Boolean).join(' ');
export const noDifferences = (first: string, second: string): string => `There are no changes between "${first}" and "${second}".`;
export const noRemoteToCompare = 'The current branch has no remote branch to compare with.';

export const NO_COMMITS = 'There are no commits yet.',
	NO_FILE_CHANGES = 'No files were changed.',
	LOADING = 'Loading...',
	LOAD_MORE = 'Load More...';
/** Texts from `timelinePane.ts`. */
export const NO_TIMELINE = 'The active editor cannot provide timeline information.',
	EMPTY_TIMELINE = 'No timeline information was provided.';
export const historyIsCut = (count: number): string => `Only the latest ${count} commits are listed.`;

/** Operations that take longer. */
export const ACTIVITIES = { checkout: 'Checking out...', sync: 'Syncing...' } as const;

/** What is visible instead of the list of changes. */
export const STATES = {
	noFolder: 'In order to use Git features, you can open a folder containing a Git repository.',
	loading: 'Scanning folder for Git repositories...',
	missing: 'Install Git, a popular source control system, to track code changes and collaborate with others.',
	none: "The folder currently open doesn't have a Git repository.",
	// The question and the button are from Workspace Trust, and we describe the reason ourselves, because here trust only enables Git.
	untrusted: 'Do you trust the authors of the files in this repository? Its settings can make Git run programs on this computer.',
} as const;
export const TRUST = 'Yes, I trust the authors';
