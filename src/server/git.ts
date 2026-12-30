import type { ChildProcess } from 'node:child_process';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { GIT_READ_TIMEOUT_MS, GIT_WRITE_TIMEOUT_MS, MAX_FILE_BYTES, MAX_GIT_CHANGES } from '../shared/limits.js';
import type { GitChange, GitChangeType, GitRepositoryStatus, GitState, GitVersion } from '../shared/protocol.js';
import {
	findGit,
	Git,
	GitError,
	GitErrorCodes,
	type CancellationToken,
	type IFileStatus,
	type ILogService,
	type Repository,
	type SpawnOptions,
} from '../upstream/git.js';
import type { TrustStore } from './trust.js';

/**
 * Pusta wartość usuwa zmienną. `GIT_DIR` i pokrewne ustawia Git, gdy program działa jako jego edytor; wskazywałyby wtedy
 * jedno repozytorium niezależnie od otwartego katalogu.
 */
const ENVIRONMENT: NodeJS.ProcessEnv = {
	GIT_DIR: undefined,
	GIT_WORK_TREE: undefined,
	GIT_PREFIX: undefined,
	// Nazwa pliku to tylko nazwa. Bez tego odrzucenie zmian w `a*.txt` objęłoby też `ab.txt`.
	GIT_LITERAL_PATHSPECS: '1',
	// O hasło Git i `gpg` pytałyby wprost na ekranie, który zajmuje program.
	GIT_TERMINAL_PROMPT: '0',
	GPG_TTY: undefined,
};
/** Te polecenia tylko czytają repozytorium. Pozostałe mogą trwać dłużej, np. przez testy uruchamiane przy commicie. */
const READING_COMMANDS: ReadonlySet<string> = new Set(['cat-file', 'config', 'ls-files', 'ls-tree', 'rev-parse', 'show', 'status']);

/** Git z VS Code, który nie może sięgnąć do terminala użytkownika i nie działa bez końca. */
class TerminalSafeGit extends Git {
	override spawn(args: string[], options: SpawnOptions = {}): ChildProcess {
		// Osobna sesja nie ma terminala, więc ani Git, ani uruchomiony przez niego program nie zapyta o nic na ekranie.
		const child = super.spawn(args, { ...options, detached: true, env: { ...options.env, ...ENVIRONMENT } }),
			[command = ''] = args;
		const fail = (reason: string): boolean => child.emit('error', new Error(`git ${command} ${reason}`));
		const timer = setTimeout(
			() => {
				fail('did not finish in time');
				child.kill();
			},
			READING_COMMANDS.has(command) ? GIT_READ_TIMEOUT_MS : GIT_WRITE_TIMEOUT_MS,
		);
		child.once('error', () => clearTimeout(timer));
		child.prependOnceListener('exit', (_code, signal) => {
			clearTimeout(timer);
			// VS Code patrzy tylko na kod wyjścia, a proces przerwany z zewnątrz go nie ma i uchodziłby za udany.
			if (signal && !child.killed) {
				fail(`was stopped by ${signal}`);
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
const REVISIONS: Readonly<Record<GitVersion, string>> = { head: 'HEAD', index: ':0' };
const SUBMODULE_MODE = '160000';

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
		private readonly log: ILogService,
	) {}

	async status(folder: string, token: CancellationToken): Promise<GitState> {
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
			return await readStatus(root, await this.open(root), token);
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
			revision = REVISIONS[version];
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
	async commit(folder: string, message: string, all: boolean): Promise<void> {
		if (all) {
			await this.change(folder, repository => repository.add([]));
		}
		await this.change(folder, repository => repository.commit(message));
	}

	private async change(folder: string, action: (repository: Repository) => Promise<void>): Promise<void> {
		const repository = await this.trustedRepository(folder),
			change = this.writing.then(() => retryWhenLocked(() => action(repository)));
		this.writing = change.catch(() => undefined);
		await change.catch(error => {
			throw readableError(error);
		});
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
		return git.open(root, realRoot === root ? undefined : realRoot, await git.getRepositoryDotGit(root), this.log);
	}

	private findGit(): Promise<Git> {
		this.git ??= findGit([], () => true, this.log).then(
			({ path: gitPath, version }) => new TerminalSafeGit({ gitPath, version, userAgent: 'term-code' }),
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
	const gitDirectory = repository.dotGit.path;
	const [{ status, didHitLimit }, head, commit, index, isMerging] = await Promise.all([
		repository.getStatus({ limit: MAX_GIT_CHANGES, untrackedChanges: 'mixed', cancellationToken }),
		repository.getHEAD().catch(() => undefined),
		// `revParse` z VS Code czyta plik `HEAD` i zamiast commita zwraca nazwę gałęzi.
		repository.exec(['rev-parse', '--verify', '--quiet', 'HEAD']).then(
			({ stdout }) => stdout.trim(),
			() => undefined,
		),
		fs.stat(path.join(gitDirectory, 'index')).catch(() => undefined),
		fs.stat(path.join(gitDirectory, 'MERGE_HEAD')).then(
			() => true,
			() => false,
		),
	]);
	return {
		kind: 'ready',
		root,
		branch: head?.name,
		commit,
		isMerging,
		changes: status.flatMap(toChanges),
		isIncomplete: didHitLimit,
		version: [commit, index?.mtimeMs, index?.size].join(':'),
	};
}

async function retryWhenLocked(action: () => Promise<void>): Promise<void> {
	for (let attempt = 1; ; attempt++) {
		try {
			await action();
			return;
		} catch (error) {
			const isLocked = error instanceof GitError && error.gitErrorCode === GitErrorCodes.RepositoryIsLocked;
			if (!isLocked || attempt > MAX_LOCK_ATTEMPTS) {
				throw error;
			}
			await new Promise(resolve => setTimeout(resolve, attempt ** 2 * LOCK_DELAY_MS));
		}
	}
}

const MAX_ERROR_LENGTH = 500;

/** Protokół przekazuje klientowi tylko komunikat, a powód jest w tym, co wypisał Git. */
function readableError(error: unknown): unknown {
	if (!(error instanceof GitError)) {
		return error;
	}
	if (error.gitErrorCode === GitErrorCodes.NoUserNameConfigured || error.gitErrorCode === GitErrorCodes.NoUserEmailConfigured) {
		return new Error('Make sure you configure your "user.name" and "user.email" in git.', { cause: error });
	}
	const lines = `${error.stderr ?? ''}\n${error.stdout ?? ''}`
		.split(/[\r\n]+/)
		.map(line => line.trim().replace(/^(error|fatal): /, ''))
		.filter(line => line && !line.startsWith('hint:'));
	return new Error(`Git: ${lines.join(' ').slice(0, MAX_ERROR_LENGTH) || error.message}`, { cause: error });
}
