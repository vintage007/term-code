/** The contract between the client and the server. The file channel comes from VS Code; here is only what VS Code does not have. */

/** The server name in `vscode-remote://` addresses. The client uses them locally too, so that remote mode needs no changes. */
export const REMOTE_AUTHORITY = 'local';

export const RECOVERY_CHANNEL = 'termCodeRecovery';

/** A copy of content that did not reach the file: an interrupted save or changes not saved before the program ended suddenly. */
export interface RecoveredFile {
	readonly file: string;
	readonly copy: string;
}

export interface RecoveryChannelCommands {
	/** Returns the copies from previous runs and marks them as shown. */
	take: { args: undefined; result: RecoveredFile[] };
	/** Keeps the unsaved content of a file. */
	preserve: { args: { readonly file: string; readonly content: string }; result: void };
}

export const ENVIRONMENT_CHANNEL = 'termCodeEnvironment';

export interface EnvironmentChannelCommands {
	/** The user's home folder on the server. */
	userHome: { args: undefined; result: string };
}

export const SEARCH_CHANNEL = 'termCodeSearch';

/**
 * Exclusion patterns in the `glob` syntax from VS Code. `when` excludes a file only when there is another one next to it, and a pattern
 * with an exclamation mark at the start is an exception to the others.
 */
export type ExcludeGlobs = Readonly<Record<string, boolean | { readonly when: string }>>;

/** The `search.*` settings that say what to search. */
export interface SearchScope {
	/** Skips files listed in `.gitignore` and `.ignore`. */
	readonly useIgnoreFiles: boolean;
	/** Also respects the Git settings of the whole account and the files from parent folders. */
	readonly useGlobalIgnoreFiles: boolean;
	readonly useParentIgnoreFiles: boolean;
	readonly followSymlinks: boolean;
}

export interface FileSearchQuery extends SearchScope {
	/** The absolute path of the searched folder. */
	readonly folder: string;
	/** An approximate name or path. An empty one only loads the list of files. */
	readonly pattern: string;
	/** Queries with the same key use a file list loaded once. */
	readonly cacheKey: string;
	readonly excludes: ExcludeGlobs;
}

export interface FileSearchResult {
	/** Paths relative to the folder, best match first. */
	readonly paths: string[];
	/** The folder has more files than the list covers. */
	readonly isIncomplete: boolean;
}

/** The searched folder and restrictions that concern only it. Patterns have the `glob` syntax from VS Code. */
export interface TextSearchFolder {
	/** The absolute path of the folder. */
	readonly path: string;
	/** None means all files. */
	readonly includes?: readonly string[];
	readonly excludes: ExcludeGlobs;
}

export interface TextSearchQuery extends SearchScope {
	readonly pattern: string;
	readonly isRegExp: boolean;
	readonly isCaseSensitive: boolean;
	readonly isWordMatch: boolean;
	readonly isMultiline: boolean;
	readonly folders: readonly TextSearchFolder[];
	/** None means all files. */
	readonly includes?: readonly string[];
	readonly excludes: ExcludeGlobs;
	readonly ignoreGlobCase: boolean;
	/** How many characters after the start of a match the line preview contains. */
	readonly charsPerLine: number;
}

export interface TextRange {
	/** Lines and columns counted from zero. */
	readonly startLineNumber: number;
	readonly startColumn: number;
	readonly endLineNumber: number;
	readonly endColumn: number;
}

/** Matches in one part of a file: `source` is the place in the file, and `preview` in the preview text. */
export interface TextSearchMatches {
	readonly previewText: string;
	readonly rangeLocations: { readonly source: TextRange; readonly preview: TextRange }[];
}

export interface TextSearchFile {
	/** The absolute path of the file. */
	readonly path: string;
	readonly results: TextSearchMatches[];
}

/** The last event is always `done` or `error`. */
export type TextSearchEvent =
	| { readonly type: 'files'; readonly files: readonly TextSearchFile[] }
	| {
			readonly type: 'done';
			/** There are more matches than the limit covers. */
			readonly limitHit: boolean;
			readonly timedOut: boolean;
			/** Warnings, e.g. about looped links. */
			readonly warnings: readonly string[];
	  }
	| { readonly type: 'error'; readonly message: string };

export interface SearchChannelEvents {
	/** Searches the content of files. The search lasts as long as the client listens; unregistering interrupts it. */
	text: { args: TextSearchQuery; event: TextSearchEvent };
}

export interface SearchChannelCommands {
	files: { args: FileSearchQuery; result: FileSearchResult };
	/** Releases the file list with the given key. */
	forgetFiles: { args: string; result: void };
}

export const TERMINAL_CHANNEL = 'termCodeTerminal';

export interface TerminalLaunch {
	/** A number assigned by the client, unique within this connection. */
	readonly id: number;
	/** An absolute path; without it the shell starts in the home folder. */
	readonly cwd: string | undefined;
	readonly columns: number;
	readonly rows: number;
}

/** The last event is always `exit` or `error`. */
export type TerminalEvent =
	| { readonly type: 'data'; readonly data: string }
	/** The name of the program in the foreground. */
	| { readonly type: 'title'; readonly title: string }
	| { readonly type: 'exit'; readonly code: number }
	/** The shell could not be started. */
	| { readonly type: 'error'; readonly message: string };

export interface TerminalChannelEvents {
	/** Starts a shell. It runs as long as the client listens. */
	run: { args: TerminalLaunch; event: TerminalEvent };
}

export interface TerminalChannelCommands {
	input: { args: { readonly id: number; readonly data: string }; result: void };
	resize: { args: { readonly id: number; readonly columns: number; readonly rows: number }; result: void };
	/** The client has processed this many characters. Without confirmations the server holds up a program that writes too fast. */
	acknowledge: { args: { readonly id: number; readonly characters: number }; result: void };
}

export const GIT_CHANNEL = 'termCodeGit';

/** A group on the list of changes: conflicts, staged changes and the others. */
export type GitChangeGroup = 'merge' | 'index' | 'workingTree';

/** The kind of change. Corresponds to the `Status` enum from the Git extension in VS Code, without repeating the group in it. */
export type GitChangeType =
	| 'modified'
	| 'added'
	| 'deleted'
	| 'renamed'
	| 'copied'
	| 'typeChanged'
	| 'untracked'
	| 'intentToAdd'
	| 'intentToRename'
	| 'bothDeleted'
	| 'addedByUs'
	| 'deletedByThem'
	| 'addedByThem'
	| 'deletedByUs'
	| 'bothAdded'
	| 'bothModified';

export interface GitFileChange {
	readonly type: GitChangeType;
	/** The path relative to the repository folder. */
	readonly path: string;
	/** The previous path of a renamed file or the path of the original of a copy. */
	readonly originalPath: string | undefined;
}
/** A change that is not in any commit yet. */
export interface GitChange extends GitFileChange {
	readonly group: GitChangeGroup;
}

/** The branch on another server that the current one is connected to. */
export interface GitUpstream {
	readonly remote: string;
	readonly name: string;
	/** Commits that are not on the server yet. */
	readonly ahead: number;
	/** Commits from the server that are not here yet. The number concerns the state from the last fetch. */
	readonly behind: number;
}

export interface GitRemote {
	readonly name: string;
	readonly url: string | undefined;
	/** It only allows pulling. */
	readonly isReadOnly: boolean;
}

/** An operation that Git started and did not finish, because it hit a conflict. */
export type GitOperation = 'merge' | 'rebase' | 'cherryPick' | 'revert';

/** The place in the history where the user works. */
export interface GitHead {
	readonly kind: 'ready';
	/** The absolute path of the repository folder. It may be a parent of the open one. */
	readonly root: string;
	/** There is none when a specific commit was chosen instead of a branch. */
	readonly branch: string | undefined;
	/** The chosen tag, unless a branch was chosen. */
	readonly tag: string | undefined;
	/** There is none in a repository without commits. */
	readonly commit: string | undefined;
	readonly upstream: GitUpstream | undefined;
	readonly remotes: readonly GitRemote[];
	readonly operation: GitOperation | undefined;
}

export interface GitRepositoryStatus extends GitHead {
	readonly changes: readonly GitChange[];
	/** There are more changes than the list covers. */
	readonly isIncomplete: boolean;
	/** A different value means that the commit or the changes staged for it have changed. */
	readonly version: string;
	/** A different value means that branches or tags have changed, so the history may have too. */
	readonly refsVersion: string;
}

/** The reason why there is no data from the repository. */
export type GitUnavailable =
	/** There is no `git` program on the server. */
	| { readonly kind: 'missing' }
	/** The folder does not belong to any repository. */
	| { readonly kind: 'none' }
	/** The repository configuration may run programs, so Git waits for the user's approval. */
	| { readonly kind: 'untrusted'; readonly root: string };

export type GitState = GitUnavailable | GitRepositoryStatus;

export interface GitRefName {
	readonly type: 'branch' | 'remoteBranch' | 'tag';
	/** Without the `refs/…/` prefix. A branch from another server has the server's name at the start, e.g. `origin/main`. */
	readonly name: string;
}

/** A place in the history: a branch, a tag or a commit alone. */
export type GitRevision = GitRefName | { readonly type: 'commit'; readonly name: string };

export interface GitRef extends GitRefName {
	readonly commit: string | undefined;
	/** The last commit: the time in milliseconds and the first line of the message. */
	readonly date: number | undefined;
	readonly message: string | undefined;
	/** Only for a branch connected to a branch on another server. */
	readonly ahead: number | undefined;
	readonly behind: number | undefined;
}

/**
 * What to do with uncommitted changes that the switch would overwrite: nothing (it then fails), stash them, move them to the other branch
 * or discard them permanently.
 */
export type GitLocalChanges = 'keep' | 'stash' | 'migrate' | 'discard';

export interface GitCheckout {
	readonly folder: string;
	/** Without it the current place in the history applies. */
	readonly ref: GitRevision | undefined;
	/** The name of the branch to create at `ref`. */
	readonly newBranch: string | undefined;
	readonly localChanges: GitLocalChanges;
}

export interface GitCommitRequest {
	readonly folder: string;
	/** Without it an amended commit keeps its message, and a new one is not made. */
	readonly message: string | undefined;
	/** First stages all changes. */
	readonly all: boolean;
	/** Amends the last commit instead of creating another. */
	readonly amend?: boolean;
}

export interface GitPull {
	readonly folder: string;
	/** How to join the commits from here and from the server. `default` means the Git settings. */
	readonly mode: 'default' | 'merge' | 'rebase';
	/** Pulls also when the server has the same changes in different commits. */
	readonly evenIfRebased: boolean;
}

/**
 * A question asked by Git or SSH, e.g. about a password. The text comes from them, and partly from another server. `end` means that the
 * answer is no longer needed.
 */
export type GitPromptEvent =
	{ readonly type: 'ask'; readonly id: number; readonly text: string } | { readonly type: 'end'; readonly id: number };

export interface GitChannelEvents {
	/** Without a listener, all questions are answered with a refusal. */
	prompt: { args: undefined; event: GitPromptEvent };
}

/** The version of a file from the last commit, staged for the next one, or from the given commit. */
export type GitVersion = 'head' | 'index' | { readonly commit: string };

export interface GitCommit {
	/** The full identifier. */
	readonly id: string;
	/** The first commit in a repository has none, and a merge commit has at least two. */
	readonly parents: readonly string[];
	readonly message: string;
	readonly author: string;
	/** The time in milliseconds. */
	readonly date: number | undefined;
	/** The branches and tags that point to this commit. */
	readonly refs: readonly GitRefName[];
}
/** A commit that changed the file. */
export interface GitFileCommit extends GitCommit {
	/** The path of the file in this commit. The file may have been renamed later. */
	readonly path: string;
}
/** Newest first. */
export interface GitCommits<T extends GitCommit = GitCommit> {
	readonly commits: readonly T[];
	/** There are more older commits. */
	readonly isIncomplete: boolean;
}
/**
 * Whose history: of the current branch together with its counterpart on the server, of all branches and tags, or of a single chosen one.
 */
export type GitHistoryScope = 'auto' | 'all' | GitRefName;

/** The commit on which an action is performed. */
export interface GitCommitTarget {
	readonly folder: string;
	/** The identifier of the commit, full or abbreviated. */
	readonly commit: string;
}
export interface GitCommitCopy extends GitCommitTarget {
	/** A merge commit works only with this approval, and then all changes that it brought into the branch count. */
	readonly evenIfMerge: boolean;
}

export interface GitPaths {
	/** The folder open in the program. */
	readonly folder: string;
	/** Paths relative to the repository folder. */
	readonly paths: readonly string[];
}

export interface GitChannelCommands {
	status: { args: { readonly folder: string }; result: GitState };
	/** The same without the list of changes, so it is fast also in a large repository. */
	head: { args: { readonly folder: string }; result: GitUnavailable | GitHead };
	/** The user trusts the repository that the folder belongs to. `root` comes from the answer that the user saw. */
	trust: { args: { readonly folder: string; readonly root: string }; result: void };
	/** The content of a file in the given version. No result when it does not exist in this version. */
	content: {
		args: { readonly folder: string; readonly path: string; readonly version: GitVersion };
		result: { readonly buffer: Uint8Array } | undefined;
	};
	/** Stages changes for the next commit. */
	stage: { args: GitPaths; result: void };
	/** The opposite of `stage`; files on disk stay unchanged. */
	unstage: { args: GitPaths; result: void };
	/** Deletes files from the disk and from the repository. Concerns a conflict in which one side deleted the file. */
	remove: { args: GitPaths; result: void };
	/** Restores files to the staged version. */
	restore: { args: GitPaths; result: void };
	/** Deletes from the disk files that Git does not track. */
	clean: { args: GitPaths; result: void };
	commit: { args: GitCommitRequest; result: void };
	/** Branches and tags, most recently changed first. */
	refs: { args: { readonly folder: string }; result: { readonly refs: readonly GitRef[]; readonly isIncomplete: boolean } };
	/** `blocked` means that the switch would overwrite uncommitted changes. */
	checkout: { args: GitCheckout; result: 'done' | 'blocked' };
	/** `notMerged` means that commits that exist nowhere else would disappear with the branch. */
	deleteBranch: { args: { readonly folder: string; readonly name: string; readonly force: boolean }; result: 'done' | 'notMerged' };
	/** Restores the most recently stashed changes. */
	popStash: { args: { readonly folder: string }; result: void };
	/** Without `remote` fetches from the default server, and with `all` from all of them. */
	fetch: { args: { readonly folder: string; readonly remote: string | undefined; readonly all: boolean }; result: void };
	/**
	 * `maybeRebased`: the server has the same changes in different commits. `diverged`: there are commits on both sides, and Git does not
	 * know how to join them.
	 */
	pull: { args: GitPull; result: 'done' | 'maybeRebased' | 'diverged' };
	/**
	 * Pushes the current branch to where it is pulled from. `overwriteBranch` is the name of the current branch that the user agreed to
	 * replace on the server. Without it, and also when there are commits there that this branch has not seen, the server refuses.
	 */
	push: { args: { readonly folder: string; readonly overwriteBranch?: string }; result: void };
	/** Creates the current branch on another server and connects it to that one. */
	publish: { args: { readonly folder: string; readonly remote: string }; result: void };
	history: { args: { readonly folder: string; readonly scope: GitHistoryScope; readonly limit: number }; result: GitCommits };
	/** The commits that changed the file, also under an earlier name. */
	fileHistory: { args: { readonly folder: string; readonly path: string; readonly limit: number }; result: GitCommits<GitFileCommit> };
	/** The files in which two commits differ. Without `original` these are all files from `modified`. */
	compare: {
		args: { readonly folder: string; readonly original: string | undefined; readonly modified: string };
		result: { readonly changes: readonly GitFileChange[]; readonly isIncomplete: boolean };
	};
	/** Creates a commit that reverses the changes from the given one. `merge` means that it is a merge commit and approval is needed. */
	revert: { args: GitCommitCopy; result: 'done' | 'merge' };
	/** Repeats the changes from the given commit on the current branch. */
	cherryPick: { args: GitCommitCopy; result: 'done' | 'merge' };
	/**
	 * Moves the current branch to the given commit. With `keepChanges` the changes from the skipped commits stay in the files, staged for
	 * the next one. Does not touch uncommitted changes: when it would have to overwrite them, it ends with an error.
	 */
	reset: { args: GitCommitTarget & { readonly keepChanges: boolean }; result: void };
	/** Removes the last commit and leaves its changes staged for the next one. Returns the message of the removed one. */
	undoCommit: { args: { readonly folder: string; readonly evenIfMerge: boolean }; result: { readonly message: string } | 'merge' };
	/** Without `commit` the tag points to the current place in the history. */
	createTag: {
		args: { readonly folder: string; readonly name: string; readonly message: string | undefined; readonly commit: string | undefined };
		result: void;
	};
	/** Continues a rebase, cherry-pick or revert after conflicts are resolved. */
	continueOperation: { args: { readonly folder: string }; result: void };
	/** Abandons an operation held up by a conflict and goes back to the state before it. */
	abort: { args: { readonly folder: string }; result: void };
	/** Without `answer` this is a refusal, which stops the command. */
	answer: { args: { readonly id: number; readonly answer: string | undefined }; result: void };
}
