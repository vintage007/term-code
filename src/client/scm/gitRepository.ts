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
import { Disposable, Emitter, toDisposable, URI } from '../../upstream/editor.js';
import { serverUri, type ServerConnection } from '../connection.js';

/** Co tyle sprawdzamy zmiany, których program sam nie widzi, np. z terminala. */
const POLL_MS = 3_000;
/** W dużym repozytorium `git status` trwa długo, więc przerwa jest tyle razy dłuższa od niego i nie obciąża serwera. */
const POLL_IDLE_FACTOR = 20;
/** Zapis kilku plików naraz to jedno odświeżenie. */
const REFRESH_DELAY_MS = 200;

export type RepositoryState =
	| GitState
	/** Nie ma otwartego katalogu. */
	| { readonly kind: 'noFolder' }
	| { readonly kind: 'loading' }
	| { readonly kind: 'error'; readonly message: string };

/** Co widać na ekranie: listę zmian lub porównanie, sam pasek stanu z gałęzią albo nic z Gita. */
export type WatchedPart = 'changes' | 'head' | 'nothing';

/** Długie działanie, którego postęp widać i którego nie wolno zacząć drugi raz. */
export type GitActivity = 'checkout' | 'sync';

/** Repozytorium otwartego katalogu, takie jak widzi je serwer. */
export class GitRepository extends Disposable {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly didChangeVersion = this._register(new Emitter<void>());
	/** Zmienił się commit albo zmiany wybrane do następnego, więc porównania trzeba wczytać od nowa. */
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
	/** Gałąź i jej połączenie z innym serwerem. Może być nowsze niż `status`, gdy listy zmian nie widać. */
	get head(): GitHead | undefined {
		return this.currentHead;
	}
	get activity(): GitActivity | undefined {
		return this.currentActivity;
	}
	/** Trwa zmiana w repozytorium, np. commit z testami. */
	get isChanging(): boolean {
		return this.runningChanges > 0;
	}

	setFolder(folder: URI | undefined): void {
		this.folder = folder;
		this.currentHead = undefined;
		this.update({ kind: folder ? 'loading' : 'noFolder' });
		this.refreshWatched();
	}

	/** Pyta serwer tylko o to, co widać na ekranie. Lista zmian w dużym repozytorium powstaje długo, a gałąź od razu. */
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

	/** Kończy się po zapytaniu, które zaczęło się już po wywołaniu, więc wynik obejmuje wcześniejsze zmiany. */
	refresh(): Promise<void> {
		this.queued ??= this.loading.then(() => {
			this.queued = undefined;
			this.loading = this.load('status');
			return this.loading;
		});
		return this.queued;
	}
	/** Odświeża samą gałąź i ją zwraca, o ile repozytorium jest i użytkownik mu ufa. */
	async refreshHead(): Promise<GitHead | undefined> {
		await (this.queued ?? (this.loading = this.loading.then(() => this.load('head'))));
		return this.currentHead;
	}

	/** Coś się zmieniło na dysku. */
	refreshSoon(): void {
		if (this.watched === 'changes') {
			this.schedule(REFRESH_DELAY_MS);
		}
	}

	/** Wykonuje działanie, które może składać się z kilku zmian, i mówi w tym czasie, że trwa. */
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
	/** Zmiana nazwy to też usunięcie starej. Bez niej zostałaby na liście jako osobna zmiana. */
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
	/** Bez nazwy pobiera z domyślnego serwera. */
	fetch(remote?: string): Promise<void> {
		return this.change(folder => this.connection.git('fetch', { folder, remote, all: false }));
	}
	fetchAll(): Promise<void> {
		return this.change(folder => this.connection.git('fetch', { folder, remote: undefined, all: true }));
	}
	pull(options: Omit<GitPull, 'folder'>): Promise<GitChannelCommands['pull']['result']> {
		return this.change(folder => this.connection.git('pull', { folder, ...options }));
	}
	/** `overwriteBranch` to bieżąca gałąź, o ile użytkownik zgodził się zastąpić ją na serwerze. */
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
	/** Kończy rebase, cherry-pick albo revert wstrzymany przez konflikt. */
	continueOperation(): Promise<void> {
		return this.change(folder => this.connection.git('continueOperation', { folder }));
	}
	/** Rezygnuje z działania wstrzymanego przez konflikt. */
	abort(): Promise<void> {
		return this.change(folder => this.connection.git('abort', { folder }));
	}

	history(scope: GitHistoryScope, limit: number): Promise<GitCommits> {
		return this.connection.git('history', { folder: this.requireFolder(), scope, limit });
	}
	/** Commity, które zmieniły plik. */
	fileHistory(path: string, limit: number): Promise<GitCommits<GitFileCommit>> {
		return this.connection.git('fileHistory', { folder: this.requireFolder(), path, limit });
	}
	/** Pliki, którymi różnią się dwa commity. */
	compare(original: string | undefined, modified: string): Promise<GitChannelCommands['compare']['result']> {
		return this.connection.git('compare', { folder: this.requireFolder(), original, modified });
	}

	async content(path: string, version: GitVersion): Promise<Uint8Array | undefined> {
		return (await this.connection.git('content', { folder: this.requireFolder(), path, version }))?.buffer;
	}

	uriOf(path: string): URI {
		return URI.joinPath(serverUri(this.status?.root ?? '/'), path);
	}
	/** Zmiany w pliku. Plik wybrany do commita i zmieniony potem jeszcze raz ma dwie. */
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
		// W tym czasie użytkownik mógł otworzyć inny katalog.
		if (this.folder === folder) {
			this.updateHead(state);
			if (state.kind !== 'ready' || isStatus(state)) {
				this.update(state);
			}
		}
		// Bez repozytorium na pasku stanu nie ma czego odświeżać. Gdy powstanie, zauważy je widok z listą zmian.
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
			// Pojedyncze nieudane zapytanie, np. przy obciążonym dysku. Gałąź na pasku nie ma przez to migać.
			return;
		}
		const head = state.kind === 'ready' ? toHead(state) : undefined;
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
