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
 * Pusta wartość usuwa zmienną. `GIT_DIR` i pokrewne ustawia Git, gdy program działa jako jego edytor; wskazywałyby wtedy
 * jedno repozytorium niezależnie od otwartego katalogu.
 */
const ENVIRONMENT: NodeJS.ProcessEnv = {
	GIT_DIR: undefined,
	GIT_WORK_TREE: undefined,
	GIT_PREFIX: undefined,
	// O hasło Git i `gpg` pytałyby wprost na ekranie, który zajmuje program. Git i SSH pytają przez `Askpass`.
	GIT_TERMINAL_PROMPT: '0',
	GPG_TTY: undefined,
};
/** Nazwa pliku to tylko nazwa. Bez tego odrzucenie zmian w `a*.txt` objęłoby też `ab.txt`. */
const LITERAL_PATHS: NodeJS.ProcessEnv = { GIT_LITERAL_PATHSPECS: '1' };
/**
 * Tym poleceniom nie podajemy nazw plików, a uruchamiają zaczepy i inne polecenia Gita, które używają wzorców. `stash`
 * zostawiałby wtedy na miejscu nowe pliki, bo sprząta je przez `git clean :/`.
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
 * Te polecenia tylko czytają repozytorium, więc nie pytają o hasła: część z nich program wykonuje sam co kilka sekund.
 * Pozostałe mogą trwać dłużej, np. przez testy uruchamiane przy commicie.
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
	'rev-parse',
	'show',
	'status',
	'symbolic-ref',
]);

/** Nazwa polecenia. VS Code poprzedza niektóre ustawieniem, np. `-c user.useConfigOnly=true commit`. */
const commandOf = ([first = '', , ...rest]: readonly string[]): string => (first === '-c' ? commandOf(rest) : first);

/** Git z VS Code, który nie może sięgnąć do terminala użytkownika i nie działa bez końca. */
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
		};
		const questions = isReading ? undefined : this.askpass.open(() => stop(new CancellationError()));
		// Osobna sesja nie ma terminala, więc ani Git, ani uruchomiony przez niego program nie zapyta o nic na ekranie.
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
			// VS Code patrzy tylko na kod wyjścia, a proces przerwany z zewnątrz go nie ma i uchodziłby za udany.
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

/** Dzieli wynik `git status` na grupy tak samo jak VS Code (`repository.ts`). Plik może być w dwóch grupach naraz. */
export function toChanges({ x, y, path: first, rename }: IFileStatus): GitChange[] {
	// Parser VS Code nazywa pierwszą ścieżkę `rename`, choć przy zmianie nazwy Git podaje najpierw nową.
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
		// Zmiana nazwy wybrana już do commita nie jest częścią późniejszych zmian w pliku.
		...(workingTree
			? [{ group: 'workingTree', type: workingTree, path: file, originalPath: y === 'R' ? originalPath : undefined } as const]
			: []),
	];
}

/** Zapis wersji pliku w poleceniach Gita. */
const REVISIONS = { head: 'HEAD', index: ':0' } as const;
const SUBMODULE_MODE = '160000';

/** Komunikaty warstwy Gita z VS Code opisują zwykłe stany, np. brak innego serwera, i trafiałyby do dziennika co kilka sekund. */
const SILENT_LOG = { trace: () => undefined, info: () => undefined, warn: () => undefined };

/** Gdy inny proces zajmuje repozytorium, VS Code próbuje najwyżej tyle razy, za każdym razem po dłuższej przerwie. */
const MAX_LOCK_ATTEMPTS = 10,
	LOCK_DELAY_MS = 50;

/** Repozytorium, do którego należy katalog otwarty w programie. Każde wywołanie sprawdza najpierw, czy użytkownik mu ufa. */
export class GitRepositories {
	private git: Promise<Git> | undefined;
	private opened: { readonly root: string; readonly repository: Promise<Repository> } | undefined;
	/** Zmiany w repozytorium wykonują się po kolei. */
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

	/** Czyta repozytorium albo mówi, dlaczego się nie da. */
	private async inspect<T>(folder: string, read: (root: string, repository: Repository) => Promise<T>): Promise<GitUnavailable | T> {
		const root = await findRoot(folder);
		if (root === undefined) {
			return { kind: 'none' };
		}
		if (!(await this.trusted.isTrusted(root))) {
			return { kind: 'untrusted', root };
		}
		// Po instalacji Gita program ma go znaleźć bez ponownego uruchomienia.
		if (!(await this.findGit().catch(() => undefined))) {
			return { kind: 'missing' };
		}
		try {
			return await read(root, await this.open(root));
		} catch (error) {
			if (error instanceof GitError && error.gitErrorCode === GitErrorCodes.NotAGitRepository) {
				// Np. pusty katalog o nazwie `.git`.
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
	/** Inny serwer może długo nie odpowiadać albo czekać na hasło, więc pozostałe zmiany na to nie czekają. */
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
			// Nieudanej próby nie pamiętamy, bo użytkownik mógł w tym czasie naprawić repozytorium.
			repository.catch(() => (this.opened = undefined));
		}
		return this.opened.repository;
	}

	private async load(root: string): Promise<Repository> {
		const git = await this.findGit(),
			realRoot = await fs.realpath(root);
		// Gdy `.git` jest uszkodzony, Git szuka wyżej i trafiłby do repozytorium, o którego zaufanie nikt nie pytał.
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

/** Szuka `.git` bez uruchamiania Gita, bo nie wiadomo jeszcze, czy użytkownik ufa repozytorium. */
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

/** Wykonuje działanie, a gdy inny proces zajmuje repozytorium, czeka na nie. Błąd opisuje słowami Gita. */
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
