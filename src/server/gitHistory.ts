import { createHash } from 'node:crypto';
import * as path from 'node:path';
import { MAX_COMMIT_MESSAGE_LENGTH, MAX_GIT_CHANGES, MAX_GIT_REFS, MAX_HISTORY_MESSAGE_LENGTH } from '../shared/limits.js';
import type {
	GitChangeType,
	GitChannelCommands,
	GitCommit,
	GitCommits,
	GitFileCommit,
	GitHistoryScope,
	GitRefName,
} from '../shared/protocol.js';
import { GitError, GitErrorCodes, Status, URI, type Commit, type Repository } from '../upstream/git.js';
import { fullName, readOperation } from './gitBranches.js';

/**
 * The commit history and actions on a selected commit. Corresponds to `historyProvider.ts` and `commands.ts` from the Git extension in VS
 * Code.
 */

/** The identifier of an empty tree, with which the first commit is compared. It depends on the hash function, and Git knows both. */
const EMPTY_TREES: Readonly<Record<number, string>> = {
	40: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
	64: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
};
/** What percentage of the content must match for a deleted and an added file to count as one moved file, as in VS Code. */
const SIMILARITY_THRESHOLD = 50;

//#region Reading
export async function readHistory(repository: Repository, scope: GitHistoryScope, limit: number): Promise<GitCommits> {
	const refNames = await revisionsIn(repository, scope);
	// Without them Git would show the history of the current place, and in a repository without commits it would end with an error.
	return refNames.length ? takePage(await repository.log({ refNames, maxEntries: limit + 1 }), limit, toCommit) : NO_COMMITS;
}
const NO_COMMITS: GitCommits<never> = { commits: [], isIncomplete: false };

async function revisionsIn(repository: Repository, scope: GitHistoryScope): Promise<string[]> {
	if (typeof scope === 'object') {
		return [fullName(scope)];
	}
	const current = (await hasCommits(repository)) ? ['HEAD'] : [];
	if (scope === 'all') {
		const refs = await repository.getRefs({ count: MAX_GIT_REFS });
		return [...current, ...new Set(refs.flatMap(({ commit }) => commit ?? []))];
	}
	const { name } = await repository.getHEAD(),
		branch = current.length && name !== undefined ? await repository.getBranch(name) : undefined;
	return branch?.upstream ? [...current, '@{upstream}'] : current;
}
/** In a new repository the branch has a name but does not point to any commit yet. */
const hasCommits = (repository: Repository): Promise<boolean> =>
	repository.exec(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
		() => true,
		() => false,
	);

/** For a folder gives the commits that changed anything inside it. */
export async function readFileHistory(repository: Repository, file: string, limit: number): Promise<GitCommits<GitFileCommit>> {
	const uri = URI.file(path.join(repository.root, file)),
		commits = await repository.logFile(uri, { follow: true, filePaths: true, maxEntries: limit + 1 });
	return takePage(commits, limit, commit => ({ ...toCommit(commit), path: commit.filePath ?? file }));
}

/** One more commit than needed is loaded. It tells whether there are more. */
const takePage = <T extends GitCommit>(commits: readonly Commit[], limit: number, convert: (commit: Commit) => T): GitCommits<T> => ({
	commits: commits.slice(0, limit).map(convert),
	isIncomplete: commits.length > limit,
});

const toCommit = ({ hash, parents, message, authorName = '', authorDate, refNames }: Commit): GitCommit => {
	const date = authorDate?.getTime();
	return {
		id: hash,
		parents,
		message: message.slice(0, MAX_HISTORY_MESSAGE_LENGTH),
		author: authorName,
		date: Number.isNaN(date) ? undefined : date,
		refs: refNames.flatMap(name => toRefName(name) ?? []),
	};
};
const DECORATIONS: readonly (readonly [prefix: string, type: GitRefName['type']])[] = [
	['HEAD -> refs/heads/', 'branch'],
	['refs/heads/', 'branch'],
	['refs/remotes/', 'remoteBranch'],
	['tag: refs/tags/', 'tag'],
];
function toRefName(decoration: string): GitRefName | undefined {
	const [prefix, type] = DECORATIONS.find(([start]) => decoration.startsWith(start)) ?? [];
	// `origin/HEAD` only points to the default branch, which is listed separately.
	return prefix === undefined || type === undefined || (type === 'remoteBranch' && decoration.endsWith('/HEAD'))
		? undefined
		: { type, name: decoration.slice(prefix.length) };
}

/** Changes together with every branch and tag, also those moved in the terminal. */
export async function readRefsVersion(repository: Repository, commit: string | undefined): Promise<string> {
	const { stdout } = await repository.exec(['for-each-ref', '--format=%(objectname) %(refname)']);
	return createHash('sha256')
		.update(`${commit ?? ''}\n${stdout}`)
		.digest('hex');
}

const CHANGE_TYPES: ReadonlyMap<number, GitChangeType> = new Map([
	[Status.INDEX_ADDED, 'added'],
	[Status.MODIFIED, 'modified'],
	[Status.DELETED, 'deleted'],
	[Status.INDEX_RENAMED, 'renamed'],
]);
export async function compare(
	repository: Repository,
	original: string | undefined,
	modified: string,
): Promise<GitChannelCommands['compare']['result']> {
	const from = original ?? EMPTY_TREES[modified.length];
	if (from === undefined) {
		throw new Error('The first commit requires a full identifier');
	}
	const changes = await repository.diffTrees(from, modified, { similarityThreshold: SIMILARITY_THRESHOLD }),
		relative = (uri: URI): string => path.relative(repository.root, uri.fsPath);
	return {
		changes: changes.slice(0, MAX_GIT_CHANGES).map(({ status, uri, originalUri }) => {
			const type = CHANGE_TYPES.get(status) ?? 'modified';
			return { type, path: relative(uri), originalPath: type === 'renamed' ? relative(originalUri) : undefined };
		}),
		isIncomplete: changes.length > MAX_GIT_CHANGES,
	};
}
//#endregion

//#region Changes to the history
/** A merge commit has several parents. The first is the branch merged into, so the difference relative to it counts. */
const FROM_FIRST_PARENT = ['--mainline', '1'];

export async function copyCommit(
	repository: Repository,
	command: 'revert' | 'cherry-pick',
	commit: string,
	evenIfMerge: boolean,
): Promise<'done' | 'merge'> {
	const options = [...(command === 'revert' ? ['--no-edit'] : []), ...(evenIfMerge ? FROM_FIRST_PARENT : [])];
	try {
		await runCopying(repository, command, [...options, commit]);
		return 'done';
	} catch (error) {
		if (error instanceof GitError && /is a merge but no -m option was given/.test(error.stderr ?? '')) {
			return 'merge';
		}
		throw error;
	}
}

export async function continueOperation(repository: Repository): Promise<void> {
	const operation = await readOperation(repository);
	if (operation === 'rebase') {
		await repository.rebaseContinue();
	} else if (operation === 'cherryPick' || operation === 'revert') {
		await runCopying(repository, operation === 'revert' ? 'revert' : 'cherry-pick', ['--continue']);
	} else {
		throw new Error('There is nothing to continue.');
	}
}

/** The second message is from VS Code, which has no reverting of commits. */
const EMPTY_RESULTS = {
	revert: 'The changes of this commit are no longer in the current branch.',
	'cherry-pick': 'The changes are already present in the current branch.',
} as const;

async function runCopying(repository: Repository, command: 'revert' | 'cherry-pick', args: readonly string[]): Promise<void> {
	try {
		// An editor that does nothing keeps the message prepared by Git.
		await repository.exec([command, ...args], { env: { GIT_EDITOR: 'true' } });
	} catch (error) {
			if (isConflict(error) && (await readOperation(repository))) {
				error.gitErrorCode = GitErrorCodes.Conflict;
			}
		if (!isEmptyResult(error)) {
			throw error;
		}
		// Git then waits for a decision, and an empty commit is of no use. VS Code does the same.
		if (await readOperation(repository)) {
			await repository.exec([command, '--abort']);
		}
		throw new Error(EMPTY_RESULTS[command], { cause: error });
	}
/** Git 2.20 does not list the files in conflict. It says the same when it did not even start, but then there is nothing to finish. */
const isConflict = (error: unknown): error is GitError => error instanceof GitError && /could not (apply|revert) /.test(error.stderr ?? '');
}
const isEmptyResult = (error: unknown): boolean =>
	error instanceof GitError &&
	(/The previous cherry-pick is now empty/.test(error.stderr ?? '') ||
		/^(nothing to commit|nothing added to commit|no changes added to commit)/m.test(error.stdout ?? ''));

export async function reset(repository: Repository, commit: string, keepChanges: boolean): Promise<void> {
	if (keepChanges) {
		await repository.reset(commit);
		return;
	}
	try {
		// An ordinary `--hard` would also discard uncommitted changes, and they cannot be recovered.
		await repository.resetKeep(commit);
	} catch (error) {
		if (error instanceof GitError && /not uptodate\. Cannot merge|would be overwritten by merge/.test(error.stderr ?? '')) {
			throw new Error('Your uncommitted changes would be lost. Commit or discard them first.', { cause: error });
		}
		throw error;
	}
}

export async function undoCommit(repository: Repository, evenIfMerge: boolean): Promise<GitChannelCommands['undoCommit']['result']> {
	if (!(await hasCommits(repository))) {
		throw new Error("Can't undo because HEAD doesn't point to any commit.");
	}
	const { parents, message } = await repository.getCommit('HEAD');
	if (parents.length > 1 && !evenIfMerge) {
		return 'merge';
	}
	if (parents.length) {
		await repository.reset('HEAD~');
	} else {
		await repository.deleteRef('HEAD');
	}
	return { message: message.slice(0, MAX_COMMIT_MESSAGE_LENGTH) };
}
//#endregion
