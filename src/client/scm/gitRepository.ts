import type { GitChange, GitRepositoryStatus, GitState } from '../../shared/protocol.js';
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

/** Repozytorium otwartego katalogu, takie jak widzi je serwer. */
export class GitRepository extends Disposable {
	private readonly didChange = this._register(new Emitter<void>());
	readonly onDidChange = this.didChange.event;
	private readonly didChangeVersion = this._register(new Emitter<void>());
	/** Zmienił się commit albo zmiany wybrane do następnego, więc porównania trzeba wczytać od nowa. */
	readonly onDidChangeVersion = this.didChangeVersion.event;

	private folder: URI | undefined;
	private current: RepositoryState = { kind: 'noFolder' };
	private isWatched = false;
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
	/** Trwa zmiana w repozytorium, np. commit z testami. */
	get isChanging(): boolean {
		return this.runningChanges > 0;
	}

	setFolder(folder: URI | undefined): void {
		this.folder = folder;
		this.update({ kind: folder ? 'loading' : 'noFolder' });
		if (this.isWatched) {
			void this.refresh();
		}
	}

	/** Pyta serwer tylko wtedy, gdy wynik widać na ekranie. */
	setWatched(isWatched: boolean): void {
		if (isWatched !== this.isWatched) {
			this.isWatched = isWatched;
			clearTimeout(this.timer);
			if (isWatched) {
				void this.refresh();
			}
		}
	}

	/** Kończy się po zapytaniu, które zaczęło się już po wywołaniu, więc wynik obejmuje wcześniejsze zmiany. */
	refresh(): Promise<void> {
		this.queued ??= this.loading.then(() => {
			this.queued = undefined;
			this.loading = this.load();
			return this.loading;
		});
		return this.queued;
	}

	/** Coś się zmieniło na dysku. */
	refreshSoon(): void {
		if (this.isWatched) {
			this.schedule(REFRESH_DELAY_MS);
		}
	}

	async trust(): Promise<void> {
		const { current, folder } = this;
		if (current.kind === 'untrusted' && folder) {
			await this.change(() => this.connection.git('trust', { folder: folder.path, root: current.root }));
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
	async commit(message: string, all: boolean): Promise<void> {
		const folder = this.requireFolder();
		await this.change(() => this.connection.git('commit', { folder, message, all }));
	}

	/** Treść pliku z ostatniego commita albo wybrana do następnego. */
	async content(path: string, version: 'head' | 'index'): Promise<Uint8Array | undefined> {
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
			const folder = this.requireFolder(),
				paths = [...changes.map(({ path }) => path), ...others];
			await this.change(() => this.connection.git(command, { folder, paths }));
		}
	}

	private async change(action: () => Promise<void>): Promise<void> {
		this.runningChanges++;
		this.didChange.fire();
		try {
			await action();
		} finally {
			this.runningChanges--;
			await this.refresh();
			this.didChange.fire();
		}
	}

	private async load(): Promise<void> {
		clearTimeout(this.timer);
		const { folder } = this,
			start = Date.now();
		if (!folder) {
			return;
		}
		const state = await this.connection
			.git('status', { folder: folder.path })
			.catch((error): RepositoryState => ({ kind: 'error', message: error.message }));
		if (this._store.isDisposed) {
			return;
		}
		// W tym czasie użytkownik mógł otworzyć inny katalog.
		if (this.folder === folder) {
			this.update(state);
		}
		if (this.isWatched) {
			this.schedule(Math.max(POLL_MS, (Date.now() - start) * POLL_IDLE_FACTOR));
		}
	}

	private schedule(delay: number): void {
		clearTimeout(this.timer);
		this.timer = setTimeout(() => void this.refresh(), delay);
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
