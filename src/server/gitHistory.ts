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
import { GitError, Status, URI, type Commit, type Repository } from '../upstream/git.js';
import { fullName, readOperation } from './gitBranches.js';

/** Historia commitów i działania na wybranym. Odpowiada `historyProvider.ts` i `commands.ts` z rozszerzenia Git w VS Code. */

/** Identyfikator pustego katalogu, z którym porównuje się pierwszy commit. Zależy od funkcji skrótu, a Git zna oba. */
const EMPTY_TREES: Readonly<Record<number, string>> = {
	40: '4b825dc642cb6eb9a060e54bf8d69288fbee4904',
	64: '6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321',
};
/** Tyle procent treści musi się zgadzać, żeby usunięty i dodany plik uznać za jeden przeniesiony, jak w VS Code. */
const SIMILARITY_THRESHOLD = 50;

//#region Odczyt
export async function readHistory(repository: Repository, scope: GitHistoryScope, limit: number): Promise<GitCommits> {
	const refNames = await revisionsIn(repository, scope);
	// Bez nich Git pokazałby historię bieżącego miejsca, a w repozytorium bez commitów skończył błędem.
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
/** W nowym repozytorium gałąź ma nazwę, ale nie wskazuje jeszcze żadnego commita. */
const hasCommits = (repository: Repository): Promise<boolean> =>
	repository.exec(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
		() => true,
		() => false,
	);

/** Dla katalogu podaje commity, które zmieniły cokolwiek w środku. */
export async function readFileHistory(repository: Repository, file: string, limit: number): Promise<GitCommits<GitFileCommit>> {
	const uri = URI.file(path.join(repository.root, file)),
		commits = await repository.logFile(uri, { follow: true, filePaths: true, maxEntries: limit + 1 });
	return takePage(commits, limit, commit => ({ ...toCommit(commit), path: commit.filePath ?? file }));
}

/** Wczytany jest o jeden commit więcej, niż trzeba. Dzięki niemu wiadomo, czy są następne. */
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
	// `origin/HEAD` tylko wskazuje domyślną gałąź, która jest wymieniona osobno.
	return prefix === undefined || type === undefined || (type === 'remoteBranch' && decoration.endsWith('/HEAD'))
		? undefined
		: { type, name: decoration.slice(prefix.length) };
}

/** Zmienia się razem z każdą gałęzią i tagiem, także przesuniętymi w terminalu. */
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
		throw new Error('Pierwszy commit wymaga pełnego identyfikatora');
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

//#region Zmiany w historii
/** Commit scalający ma kilku rodziców. Pierwszym jest gałąź, do której scalano, więc liczy się różnica względem niego. */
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

/** Drugi komunikat jest z VS Code, które nie ma odwracania commitów. */
const EMPTY_RESULTS = {
	revert: 'The changes of this commit are no longer in the current branch.',
	'cherry-pick': 'The changes are already present in the current branch.',
} as const;

async function runCopying(repository: Repository, command: 'revert' | 'cherry-pick', args: readonly string[]): Promise<void> {
	try {
		// Edytor, który nic nie robi, zostawia opis przygotowany przez Gita.
		await repository.exec([command, ...args], { env: { GIT_EDITOR: 'true' } });
	} catch (error) {
		if (!isEmptyResult(error)) {
			throw error;
		}
		// Git czeka wtedy na decyzję, a pusty commit do niczego się nie przyda. VS Code robi tak samo.
		if (await readOperation(repository)) {
			await repository.exec([command, '--abort']);
		}
		throw new Error(EMPTY_RESULTS[command], { cause: error });
	}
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
		// Zwykłe `--hard` odrzuciłoby też niezatwierdzone zmiany, a ich nie da się odzyskać.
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
