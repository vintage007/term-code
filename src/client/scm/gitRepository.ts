import type {
	GitChange,
	GitChannelCommands,
	GitCheckout,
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
} from '../../shared/protocol.js';
import { Disposable, Emitter, MutableDisposable, toDisposable, URI } from '../../upstream/editor.js';
import type { FileChangesEvent } from '../../upstream/remote.js';
import { serverUri, type ServerConnection } from '../connection.js';

/** How often we check for changes that the program does not see itself, e.g. from the terminal. */
const POLL_MS = 3_000;
/** In a large repository `git status` takes long, so the pause is this many times longer than it and does not load the server. */
const POLL_IDLE_FACTOR = 20;
/** Saving several files at once is one refresh. */
const REFRESH_DELAY_MS = 200;

export type RepositoryState =
	| GitState
	/** No folder is open. */
	| { readonly kind: 'noFolder' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'error'; readonly message: string };

/** What is visible on the screen: the list of changes or a comparison, only the status bar with the branch, or nothing from Git. */
export type WatchedPart = 'changes' | 'head' | 'nothing';

/** A long operation whose progress is visible and which must not be started a second time. */
export type GitActivity = 'checkout' | 'sync';

/** The repository of the open folder, as the server sees it. */
export class GitRepository extends Disposable {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly didChangeVersion = this._register(new Emitter<void>());
	/** The commit or the changes staged for the next one have changed, so comparisons must be loaded again. */
	readonly onDidChangeVersion = this.didChangeVersion.event;

	private folder: URI | undefined;
	private current: RepositoryState = { kind: 'noFolder' };
	private currentHead: GitHead | undefined;
	private currentActivity: GitActivity | undefined;
	private watched: WatchedPart = 'nothing';
	private timer: NodeJS.Timeout | undefined;
	private loading: Promise<void> = Promise.resolve();
	private queued: Promise<void> | undefined;
	private runningChanges = 0;
	private gitFolder: URI | undefined;
	private readonly gitFolderWatcher = this._register(new MutableDisposable());

	constructor(private readonly connection: ServerConnection) {
		super();
		this._register(toDisposable(() => clearTimeout(this.timer)));
	}

	get state(): RepositoryState {
		return this.current;
	}
	get status(): GitRepositoryStatus | undefined {
		return this.current.kind === 'ready' ? this.current : undefined;
	}
	/** The branch and its connection to another server. May be newer than `status` when the list of changes is not visible. */
	get head(): GitHead | undefined {
		return this.currentHead;
	}
	get activity(): GitActivity | undefined {
		return this.currentActivity;
	}
	/** A change in the repository is in progress, e.g. a commit with tests. */
	get isChanging(): boolean {
		return this.runningChanges > 0;
	}

	setFolder(folder: URI | undefined): void {
		this.folder = folder;
		this.currentHead = undefined;
		this.watchGitFolder(undefined);
		this.update({ kind: folder ? 'loading' : 'noFolder' });
		this.refreshWatched();
	}

	/**
	 * Asks the server only for what is visible on the screen. The list of changes in a large repository takes long, and the branch comes
	 * right away.
	 */
	setWatched(watched: WatchedPart): void {
		if (watched !== this.watched) {
			this.watched = watched;
			clearTimeout(this.timer);
			this.refreshWatched();
		}
	}
	private refreshWatched(): void {
		if (this.watched !== 'nothing') {
			void (this.watched === 'changes' ? this.refresh() : this.refreshHead());
		}
	}

	/** Finishes after a query that started after the call, so the result includes earlier changes. */
	refresh(): Promise<void> {
		this.queued ??= this.loading.then(() => {
			this.queued = undefined;
			this.loading = this.load('status');
			return this.loading;
		});
		return this.queued;
	}
	/** Refreshes only the branch and returns it, if there is a repository and the user trusts it. */
	async refreshHead(): Promise<GitHead | undefined> {
		await (this.queued ?? (this.loading = this.loading.then(() => this.load('head'))));
		return this.currentHead;
	}

	/** The status bar needs only the branch, so there only the changes made by Git itself count. */
	filesChanged(event: FileChangesEvent): void {
		if (this.watched === 'changes' || (this.watched === 'head' && this.gitFolder && event.affects(this.gitFolder))) {
			this.schedule(REFRESH_DELAY_MS);
		}
	}

	/**
	 * A commit or another branch from the terminal changes the files in this folder, so the program notices it without waiting for the next
	 * check. In a worktree and a submodule `.git` is a file, and there only the regular checks remain.
	 */
	private watchGitFolder(root: string | undefined): void {
		const folder = root === undefined ? undefined : URI.joinPath(serverUri(root), '.git');
		if (folder?.path !== this.gitFolder?.path) {
			this.gitFolder = folder;
			this.gitFolderWatcher.value = folder && this.connection.files.watch(folder, { recursive: false, excludes: [] });
		}
	}

	/** Runs an operation that may consist of several changes, and reports in the meantime that it is in progress. */
	async during<T>(activity: GitActivity, action: () => Promise<T>): Promise<T> {
		this.currentActivity = activity;
		this.didChange.fire();
		try {
			return await action();
		} finally {
			this.currentActivity = undefined;
			this.didChange.fire();
		}
	}

	async trust(): Promise<void> {
		const { current } = this;
		if (current.kind === 'untrusted') {
			await this.change(folder => this.connection.git('trust', { folder, root: current.root }));
		}
	}
	stage(changes: readonly GitChange[]): Promise<void> {
		return this.changePaths('stage', changes);
	}
	/** A rename is also the deletion of the old name. Without it, the old name would stay on the list as a separate change. */
	unstage(changes: readonly GitChange[]): Promise<void> {
		const sources = changes.flatMap(({ type, originalPath }) => (type === 'renamed' && originalPath ? [originalPath] : []));
		return this.changePaths('unstage', changes, sources);
	}
	remove(changes: readonly GitChange[]): Promise<void> {
		return this.changePaths('remove', changes);
	}
	async discard(changes: readonly GitChange[]): Promise<void> {
		await this.changePaths(
			'clean',
			changes.filter(({ type }) => type === 'untracked'),
		);
		await this.changePaths(
			'restore',
			changes.filter(({ type }) => type !== 'untracked'),
		);
	}
	async commit(request: Omit<GitCommitRequest, 'folder'>): Promise<void> {
		await this.change(folder => this.connection.git('commit', { folder, ...request }));
	}

	async refs(): Promise<GitChannelCommands['refs']['result']> {
		return this.connection.git('refs', { folder: this.requireFolder() });
	}
	checkout(target: Omit<GitCheckout, 'folder'>): Promise<'done' | 'blocked'> {
		return this.change(folder => this.connection.git('checkout', { folder, ...target }));
	}
	deleteBranch(name: string, force: boolean): Promise<'done' | 'notMerged'> {
		return this.change(folder => this.connection.git('deleteBranch', { folder, name, force }));
	}
	popStash(): Promise<void> {
		return this.change(folder => this.connection.git('popStash', { folder }));
	}
	/** Without a name pulls from the default server. */
	fetch(remote?: string): Promise<void> {
		return this.change(folder => this.connection.git('fetch', { folder, remote, all: false }));
	}
	fetchAll(): Promise<void> {
		return this.change(folder => this.connection.git('fetch', { folder, remote: undefined, all: true }));
	}
	pull(options: Omit<GitPull, 'folder'>): Promise<GitChannelCommands['pull']['result']> {
		return this.change(folder => this.connection.git('pull', { folder, ...options }));
	}
	/** `overwriteBranch` is the current branch, if the user agreed to replace it on the server. */
	push(overwriteBranch?: string): Promise<void> {
		return this.change(folder => this.connection.git('push', { folder, overwriteBranch }));
	}
	publish(remote: string): Promise<void> {
		return this.change(folder => this.connection.git('publish', { folder, remote }));
	}
	revert(commit: string, evenIfMerge: boolean): Promise<'done' | 'merge'> {
		return this.change(folder => this.connection.git('revert', { folder, commit, evenIfMerge }));
	}
	cherryPick(commit: string, evenIfMerge: boolean): Promise<'done' | 'merge'> {
		return this.change(folder => this.connection.git('cherryPick', { folder, commit, evenIfMerge }));
	}
	reset(commit: string, keepChanges: boolean): Promise<void> {
		return this.change(folder => this.connection.git('reset', { folder, commit, keepChanges }));
	}
	undoCommit(evenIfMerge: boolean): Promise<GitChannelCommands['undoCommit']['result']> {
		return this.change(folder => this.connection.git('undoCommit', { folder, evenIfMerge }));
	}
	createTag(name: string, message: string | undefined, commit: string | undefined): Promise<void> {
		return this.change(folder => this.connection.git('createTag', { folder, name, message, commit }));
	}
	/** Finishes a rebase, cherry-pick or revert held up by a conflict. */
	continueOperation(): Promise<void> {
		return this.change(folder => this.connection.git('continueOperation', { folder }));
	}
	/** Abandons an operation held up by a conflict. */
	abort(): Promise<void> {
		return this.change(folder => this.connection.git('abort', { folder }));
	}

	history(scope: GitHistoryScope, limit: number): Promise<GitCommits> {
		return this.connection.git('history', { folder: this.requireFolder(), scope, limit });
	}
	/** The commits that changed the file. */
	fileHistory(path: string, limit: number): Promise<GitCommits<GitFileCommit>> {
		return this.connection.git('fileHistory', { folder: this.requireFolder(), path, limit });
	}
	/** The files in which two commits differ. */
	compare(original: string | undefined, modified: string): Promise<GitChannelCommands['compare']['result']> {
		return this.connection.git('compare', { folder: this.requireFolder(), original, modified });
	}

	async content(path: string, version: GitVersion): Promise<Uint8Array | undefined> {
		return (await this.connection.git('content', { folder: this.requireFolder(), path, version }))?.buffer;
	}

	uriOf(path: string): URI {
		return URI.joinPath(serverUri(this.status?.root ?? '/'), path);
	}
	/** The changes in a file. A file that was staged and then changed again has two. */
	changesIn(resource: URI | undefined): GitChange[] {
		return resource ? (this.status?.changes.filter(({ path }) => this.uriOf(path).path === resource.path) ?? []) : [];
	}

	private requireFolder(): string {
		if (!this.folder) {
			throw new Error('No folder is open.');
		}
		return this.folder.path;
	}

	private async changePaths(
		command: 'stage' | 'unstage' | 'remove' | 'restore' | 'clean',
		changes: readonly GitChange[],
		others: readonly string[] = [],
	): Promise<void> {
		if (changes.length) {
			const paths = [...changes.map(({ path }) => path), ...others];
			await this.change(folder => this.connection.git(command, { folder, paths }));
		}
	}

	private async change<T>(action: (folder: string) => Promise<T>): Promise<T> {
		const folder = this.requireFolder();
		this.runningChanges++;
		this.didChange.fire();
		try {
			return await action(folder);
		} finally {
			this.runningChanges--;
			await this.refresh();
			this.didChange.fire();
		}
	}

	private async load(command: 'status' | 'head'): Promise<void> {
		clearTimeout(this.timer);
		const { folder } = this,
			start = Date.now();
		if (!folder) {
			return;
		}
		const state = await this.connection
			.git(command, { folder: folder.path })
			.catch((error): { readonly kind: 'error'; readonly message: string } => ({ kind: 'error', message: error.message }));
		if (this._store.isDisposed) {
			return;
		}
		// The user may have opened another folder in the meantime.
		if (this.folder === folder) {
			this.updateHead(state);
			if (state.kind !== 'ready' || isStatus(state)) {
				this.update(state);
			}
		}
		// Without a repository there is nothing to refresh on the status bar. When one is created, the view with the list of changes will
		// notice it.
		if (this.watched === 'changes' || (this.watched === 'head' && this.currentHead)) {
			this.schedule(Math.max(POLL_MS, (Date.now() - start) * POLL_IDLE_FACTOR));
		}
	}

	private schedule(delay: number): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => this.refreshWatched(), delay);
	}

	private updateHead(state: GitUnavailable | GitHead | { readonly kind: 'error' }): void {
		if (state.kind === 'error' && this.currentHead) {
			// A single failed query, e.g. with a busy disk. The branch on the bar should not flicker because of it.
			return;
		}
		const head = state.kind === 'ready' ? toHead(state) : undefined;
		this.watchGitFolder(head?.root);
		if (JSON.stringify(head) !== JSON.stringify(this.currentHead)) {
			this.currentHead = head;
			this.didChange.fire();
		}
	}
	private update(state: RepositoryState): void {
		if (JSON.stringify(state) === JSON.stringify(this.current)) {
			return;
		}
		const previousVersion = this.status?.version;
		this.current = state;
		if (this.status && this.status.version !== previousVersion) {
			this.didChangeVersion.fire();
		}
		this.didChange.fire();
	}
}

const isStatus = (head: GitHead): head is GitRepositoryStatus => 'changes' in head;
const toHead = ({ kind, root, branch, tag, commit, upstream, remotes, operation }: GitHead): GitHead => ({
	kind,
	root,
	branch,
	tag,
	commit,
	upstream,
	remotes,
	operation,
});
