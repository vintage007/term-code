import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { GIT_READ_TIMEOUT_MS, GIT_WRITE_TIMEOUT_MS, MAX_FILE_BYTES, MAX_GIT_CHANGES } from '../shared/limits.js';
import type {
	GitChange,
	GitChangeType,
	GitChannelCommands,
	GitCheckout,
	GitCommitCopy,
	GitCommitRequest,
	GitCommits,
	GitFileCommit,
	GitHead,
	GitHistoryScope,
	GitPull,
	GitRepositoryStatus,
	GitState,
	GitUnavailable,
	GitVersion,
} from '../shared/protocol.js';
import {
	CancellationError,
	findGit,
	Git,
	GitError,
	GitErrorCodes,
	type CancellationToken,
	type IFileStatus,
	type IGitOptions,
	type ILogService,
	type Repository,
	type SpawnOptions,
} from '../upstream/git.js';
import type { Askpass } from './askpass.js';
import * as branches from './gitBranches.js';
import { readableError } from './gitErrors.js';
import * as history from './gitHistory.js';
import type { TrustStore } from './trust.js';

/**
 * An empty value removes the variable. Git sets `GIT_DIR` and related ones when the program runs as its editor; they would then point to
 * one repository regardless of the open folder.
 */
const ENVIRONMENT: NodeJS.ProcessEnv = {
	GIT_DIR: undefined,
	GIT_WORK_TREE: undefined,
	GIT_PREFIX: undefined,
	// Git and `gpg` would ask for a password directly on the screen that the program occupies. Git and SSH ask through `Askpass`.
	GIT_TERMINAL_PROMPT: '0',
	GPG_TTY: undefined,
	// Nobody could use an editor without a terminal, and Git would wait for it. This one keeps the text prepared by Git.
	GIT_EDITOR: 'true',
};
/** A file name is just a name. Without this, discarding changes in `a*.txt` would also cover `ab.txt`. */
const LITERAL_PATHS: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
/**
 * We do not pass file names to these commands, and they run hooks and other Git commands that use patterns. `stash` would then leave new
 * files in place, because it cleans them up with `git clean :/`.
 */
const COMMANDS_WITHOUT_PATHS: ReadonlySet<string> = new Set([
	'cherry-pick',
	'commit',
	'fetch',
	'merge',
	'pull',
	'push',
	'rebase',
	'revert',
	'stash',
]);

/**
 * These commands only read the repository, so they do not ask for passwords: the program runs some of them itself every few seconds. The
 * others may take longer, e.g. because of tests run on a commit.
 */
const READING_COMMANDS: ReadonlySet<string> = new Set([
	'cat-file',
	'config',
	'diff-tree',
	'for-each-ref',
	'log',
	'ls-files',
	'ls-tree',
	'remote',
	'rev-list',
	'rev-parse',
	'show',
	'status',
	'symbolic-ref',
]);

/** The name of the command. VS Code puts a setting before some of them, e.g. `-c user.useConfigOnly=true commit`. */
const commandOf = ([first = '', , ...rest]: readonly string[]): string => (first === '-c' ? commandOf(rest) : first);

/** Also stops what Git has started, e.g. SSH, which would go on waiting for a touch of a hardware key. */
function stopGroup({ pid }: ChildProcess): void {
	try {
		// The number of a separate session is also the number of its group.
		process.kill(-pid!);
	} catch {
		// Everything has already finished, or Git did not start at all.
	}
}

/** Git from VS Code that cannot reach the user's terminal and does not run forever. */
class TerminalSafeGit extends Git {
	constructor(
		options: IGitOptions,
		private readonly askpass: Askpass,
	) {
		super(options);
	}

	override spawn(args: string[], options: SpawnOptions = {}): ChildProcess {
		const command = commandOf(args),
			isReading = READING_COMMANDS.has(command);
		const stop = (error: Error): void => {
			child.emit('error', error);
			child.kill();
			stopGroup(child);
		};
		const questions = isReading ? undefined : this.askpass.open(() => stop(new CancellationError()));
		// A separate session has no terminal, so neither Git nor a program run by it can ask for anything on the screen.
		const child = super.spawn(args, {
			...options,
			detached: true,
			env: {
				...options.env,
				...ENVIRONMENT,
				...(COMMANDS_WITHOUT_PATHS.has(command) ? {} : LITERAL_PATHS),
				...questions?.environment,
			},
		});
		const fail = (reason: string): Error => new Error(`git ${command} ${reason}`);
		const timer = setTimeout(() => stop(fail('did not finish in time')), isReading ? GIT_READ_TIMEOUT_MS : GIT_WRITE_TIMEOUT_MS);
		const finish = (): void => {
			clearTimeout(timer);
			questions?.close();
		};
		child.once('error', finish);
		child.prependOnceListener('exit', (_code, signal) => {
			finish();
			// VS Code looks only at the exit code, and a process stopped from outside has none and would pass for a successful one.
			if (signal && !child.killed) {
				child.emit('error', fail(`was stopped by ${signal}`));
			}
		});
		return child;
	}
}

const CONFLICTS: Readonly<Record<string, GitChangeType>> = {
	DD: 'bothDeleted',
	AU: 'addedByUs',
	UD: 'deletedByThem',
	UA: 'addedByThem',
	DU: 'deletedByUs',
	AA: 'bothAdded',
	UU: 'bothModified',
};
const INDEX_CHANGES: Readonly<Record<string, GitChangeType>> = {
	M: 'modified',
	A: 'added',
	D: 'deleted',
	R: 'renamed',
	C: 'copied',
	T: 'typeChanged',
};
const WORKING_TREE_CHANGES: Readonly<Record<string, GitChangeType>> = {
	M: 'modified',
	D: 'deleted',
	A: 'intentToAdd',
	R: 'intentToRename',
	T: 'typeChanged',
};

/** Divides the result of `git status` into groups the same way as VS Code (`repository.ts`). A file may be in two groups at once. */
export function toChanges({ x, y, path: first, rename }: IFileStatus): GitChange[] {
	// The VS Code parser calls the first path `rename`, although for a rename Git gives the new one first.
	const file = rename ?? first,
		originalPath = rename === undefined ? undefined : first;
	const conflict = CONFLICTS[x + y];
	if (conflict) {
		return [{ group: 'merge', type: conflict, path: file, originalPath }];
	}
	if (x === '?') {
		return [{ group: 'workingTree', type: 'untracked', path: file, originalPath }];
	}
	const index = INDEX_CHANGES[x],
		workingTree = WORKING_TREE_CHANGES[y];
	return [
		...(index ? [{ group: 'index', type: index, path: file, originalPath } as const] : []),
		// A rename that is already staged is not part of later changes in the file.
		...(workingTree
			? [{ group: 'workingTree', type: workingTree, path: file, originalPath: y === 'R' ? originalPath : undefined } as const]
			: []),
	];
}

/** The notation of a file version in Git commands. */
const REVISIONS = { head: 'HEAD', index: ':0' } as const;
const SUBMODULE_MODE = '160000';

/** Messages of the Git layer from VS Code describe ordinary states, e.g. no other server, and would go to the log every few seconds. */
const SILENT_LOG = { trace: () => undefined, info: () => undefined, warn: () => undefined };

/** When another process occupies the repository, VS Code tries at most this many times, each time after a longer pause. */
const MAX_LOCK_ATTEMPTS = 10,
	LOCK_DELAY_MS = 50;

/** The repository that the folder open in the program belongs to. Every call first checks whether the user trusts it. */
export class GitRepositories {
	private git: Promise<Git> | undefined;
	private opened: { readonly root: string; readonly repository: Promise<Repository> } | undefined;
	/** Changes in the repository run one after another. */
	private writing: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly trusted: TrustStore,
		private readonly askpass: Askpass,
		private readonly log: ILogService,
	) {}

	status(folder: string, token: CancellationToken): Promise<GitState> {
		return this.inspect(folder, (root, repository) => readStatus(root, repository, token));
	}
	head(folder: string): Promise<GitUnavailable | GitHead> {
		return this.inspect(folder, branches.readHead);
	}

	/** Reads the repository or says why it is not possible. */
	private async inspect<T>(folder: string, read: (root: string, repository: Repository) => Promise<T>): Promise<GitUnavailable | T> {
		const root = await findRoot(folder);
		if (root === undefined) {
			return { kind: 'none' };
		}
		if (!(await this.trusted.isTrusted(root))) {
			return { kind: 'untrusted', root };
		}
		// After Git is installed, the program should find it without a restart.
		if (!(await this.findGit().catch(() => undefined))) {
			return { kind: 'missing' };
		}
		try {
			return await read(root, await this.open(root));
		} catch (error) {
			if (error instanceof GitError && error.gitErrorCode === GitErrorCodes.NotAGitRepository) {
				// E.g. an empty folder named `.git`.
				return { kind: 'none' };
			}
			throw readableError(error);
		}
	}

	async trust(folder: string, root: string): Promise<void> {
		if ((await findRoot(folder)) !== root) {
			throw new Error('The repository has changed. Try again.');
		}
		await this.trusted.trust(root);
	}

	async content(folder: string, file: string, version: GitVersion): Promise<Uint8Array | undefined> {
		const repository = await this.trustedRepository(folder),
			revision = typeof version === 'string' ? REVISIONS[version] : version.commit;
		try {
			const { mode, size } = await repository.getObjectDetails(version === 'index' ? '' : revision, file);
			if (mode === SUBMODULE_MODE) {
				throw new Error(`'${file}' is a submodule`);
			}
			if (size > MAX_FILE_BYTES) {
				throw new Error(`'${file}' is too large to open`);
			}
			return await repository.buffer(revision, file);
		} catch (error) {
			const isMissing =
				error instanceof GitError &&
				(error.gitErrorCode === GitErrorCodes.UnknownPath || /Not a valid object name HEAD/.test(error.stderr ?? ''));
			if (isMissing) {
				return undefined;
			}
			throw readableError(error);
		}
	}

	stage(folder: string, paths: readonly string[]): Promise<void> {
		return this.change(folder, repository => repository.add([...paths]));
	}
	unstage(folder: string, paths: readonly string[]): Promise<void> {
		return this.change(folder, repository => repository.revert('HEAD', [...paths]));
	}
	remove(folder: string, paths: readonly string[]): Promise<void> {
		return this.change(folder, repository => repository.rm([...paths]));
	}
	restore(folder: string, paths: readonly string[]): Promise<void> {
		return this.change(folder, repository => repository.checkout('', [...paths]));
	}
	clean(folder: string, paths: readonly string[]): Promise<void> {
		return this.change(folder, repository => repository.clean([...paths]));
	}
	async commit({ folder, message, all, amend = false }: GitCommitRequest): Promise<void> {
		if (all) {
			await this.change(folder, repository => repository.add([]));
		}
		await this.change(folder, repository => repository.commit(message, { amend }));
	}

	async refs(folder: string): Promise<GitChannelCommands['refs']['result']> {
		const repository = await this.trustedRepository(folder);
		return run(() => branches.readRefs(repository));
	}
	checkout({ folder, ...target }: GitCheckout): Promise<'done' | 'blocked'> {
		return this.change(folder, repository => branches.checkout(repository, target));
	}
	deleteBranch(folder: string, name: string, force: boolean): Promise<'done' | 'notMerged'> {
		return this.change(folder, repository => branches.deleteBranch(repository, name, force));
	}
	popStash(folder: string): Promise<void> {
		return this.change(folder, branches.popStash);
	}
	continueOperation(folder: string): Promise<void> {
		return this.change(folder, history.continueOperation);
	}
	abort(folder: string): Promise<void> {
		return this.change(folder, branches.abort);
	}

	async history(folder: string, scope: GitHistoryScope, limit: number): Promise<GitCommits> {
		const repository = await this.trustedRepository(folder);
		return run(() => history.readHistory(repository, scope, limit));
	}
	async fileHistory(folder: string, file: string, limit: number): Promise<GitCommits<GitFileCommit>> {
		const repository = await this.trustedRepository(folder);
		return run(() => history.readFileHistory(repository, file, limit));
	}
	async compare(folder: string, original: string | undefined, modified: string): Promise<GitChannelCommands['compare']['result']> {
		const repository = await this.trustedRepository(folder);
		return run(() => history.compare(repository, original, modified));
	}
	revert({ folder, commit, evenIfMerge }: GitCommitCopy): Promise<'done' | 'merge'> {
		return this.change(folder, repository => history.copyCommit(repository, 'revert', commit, evenIfMerge));
	}
	cherryPick({ folder, commit, evenIfMerge }: GitCommitCopy): Promise<'done' | 'merge'> {
		return this.change(folder, repository => history.copyCommit(repository, 'cherry-pick', commit, evenIfMerge));
	}
	reset(folder: string, commit: string, keepChanges: boolean): Promise<void> {
		return this.change(folder, repository => history.reset(repository, commit, keepChanges));
	}
	undoCommit(folder: string, evenIfMerge: boolean): Promise<GitChannelCommands['undoCommit']['result']> {
		return this.change(folder, repository => history.undoCommit(repository, evenIfMerge));
	}
	createTag(folder: string, name: string, message: string | undefined, commit: string | undefined): Promise<void> {
		return this.change(folder, repository => repository.tag({ name, message, ref: commit }));
	}

	fetch(folder: string, remote: string | undefined, all: boolean): Promise<void> {
		return this.transfer(folder, repository => branches.fetch(repository, remote, all));
	}
	pull({ folder, ...options }: GitPull): Promise<GitChannelCommands['pull']['result']> {
		return this.transfer(folder, repository => branches.pull(repository, options));
	}
	push(folder: string, overwriteBranch: string | undefined): Promise<void> {
		return this.transfer(folder, repository => branches.push(repository, overwriteBranch));
	}
	publish(folder: string, remote: string): Promise<void> {
		return this.transfer(folder, repository => branches.publish(repository, remote));
	}

	private async change<T>(folder: string, action: (repository: Repository) => Promise<T>): Promise<T> {
		const repository = await this.trustedRepository(folder),
			change = this.writing.then(() => run(() => action(repository)));
		this.writing = change.catch(() => undefined);
		return change;
	}
	/** Another server may not respond for a long time or wait for a password, so other changes do not wait for it. */
	private async transfer<T>(folder: string, action: (repository: Repository) => Promise<T>): Promise<T> {
		const repository = await this.trustedRepository(folder);
		return run(() => action(repository));
	}

	private async trustedRepository(folder: string): Promise<Repository> {
		const root = await findRoot(folder);
		if (root === undefined) {
			throw new Error('The folder does not have a Git repository.');
		}
		if (!(await this.trusted.isTrusted(root))) {
			throw new Error('The repository is not trusted.');
		}
		return this.open(root);
	}

	private open(root: string): Promise<Repository> {
		if (this.opened?.root !== root) {
			const repository = this.load(root);
			this.opened = { root, repository };
			// We do not remember a failed attempt, because the user may have repaired the repository in the meantime.
			repository.catch(() => (this.opened = undefined));
		}
		return this.opened.repository;
	}

	private async load(root: string): Promise<Repository> {
		const git = await this.findGit(),
			realRoot = await fs.realpath(root);
		// When `.git` is damaged, Git searches higher up and would reach a repository that nobody asked about trusting.
		if ((await fs.realpath(await git.getRepositoryRoot(root))) !== realRoot) {
			throw new GitError({ message: 'Not a git repository', gitErrorCode: GitErrorCodes.NotAGitRepository });
		}
		return git.open(root, realRoot === root ? undefined : realRoot, await git.getRepositoryDotGit(root), SILENT_LOG);
	}

	private findGit(): Promise<Git> {
		this.git ??= findGit([], () => true, this.log).then(
			({ path: gitPath, version }) => new TerminalSafeGit({ gitPath, version, userAgent: 'term-code' }, this.askpass),
		);
		this.git.catch(() => (this.git = undefined));
		return this.git;
	}
}

/** Looks for `.git` without running Git, because it is not known yet whether the user trusts the repository. */
async function findRoot(folder: string): Promise<string | undefined> {
	for (let current = path.resolve(folder); ; current = path.dirname(current)) {
		const exists = await fs.stat(path.join(current, '.git')).then(
			() => true,
			() => false,
		);
		if (exists) {
			return current;
		}
		if (current === path.dirname(current)) {
			return undefined;
		}
	}
}

async function readStatus(root: string, repository: Repository, cancellationToken: CancellationToken): Promise<GitRepositoryStatus> {
	const [{ status, didHitLimit }, head, index] = await Promise.all([
		repository.getStatus({ limit: MAX_GIT_CHANGES, untrackedChanges: 'mixed', cancellationToken }),
		branches.readHead(root, repository),
		fs.stat(path.join(repository.dotGit.path, 'index')).catch(() => undefined),
	]);
	return {
		...head,
		refsVersion: await history.readRefsVersion(repository, head.commit),
		changes: status.flatMap(toChanges),
		isIncomplete: didHitLimit,
		version: [head.commit, index?.mtimeMs, index?.size].join(':'),
	};
}

/** Performs an operation, and when another process occupies the repository, waits for it. Describes an error in Git's words. */
async function run<T>(action: () => Promise<T>): Promise<T> {
	for (let attempt = 1; ; attempt++) {
		try {
			return await action();
		} catch (error) {
			const isLocked = error instanceof GitError && error.gitErrorCode === GitErrorCodes.RepositoryIsLocked;
			if (!isLocked || attempt > MAX_LOCK_ATTEMPTS) {
				throw readableError(error);
			}
			await new Promise(resolve => setTimeout(resolve, attempt ** 2 * LOCK_DELAY_MS));
		}
	}
}
