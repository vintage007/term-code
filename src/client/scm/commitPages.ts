import type { GitCommit, GitCommits } from '../../shared/protocol.js';
import { GIT_HISTORY_PAGE, MAX_GIT_COMMITS } from '../../shared/limits.js';

/**
 * Historia wczytywana po kawałku. Następny kawałek zastępuje cały poprzedni, bo w tym czasie gałąź mogła się przesunąć, i
 * jest dwa razy większy, żeby przewijanie długiej historii nie pytało serwera co chwilę.
 */
export class CommitPages<T extends GitCommit> {
	private loaded: readonly T[] = [];
	private limit = GIT_HISTORY_PAGE;
	private latest: symbol | undefined;
	private failure: string | undefined;
	private hasMoreOnServer = false;

	constructor(
		private readonly load: (limit: number) => Promise<GitCommits<T>>,
		private readonly didChange: () => void,
	) {}

	get commits(): readonly T[] {
		return this.loaded;
	}
	get isLoading(): boolean {
		return this.latest !== undefined;
	}
	/** Powód, dla którego nie udało się wczytać historii. */
	get error(): string | undefined {
		return this.failure;
	}
	/** Starszych commitów można jeszcze wczytać. */
	get hasMore(): boolean {
		return this.hasMoreOnServer && this.limit < MAX_GIT_COMMITS;
	}
	/** Starsze commity są, ale historia już dalej nie sięga. */
	get isCut(): boolean {
		return this.hasMoreOnServer && !this.hasMore;
	}

	clear(): void {
		this.loaded = [];
		this.limit = GIT_HISTORY_PAGE;
		this.latest = undefined;
		this.failure = undefined;
		this.hasMoreOnServer = false;
	}

	async loadMore(): Promise<void> {
		if (this.hasMore && !this.isLoading) {
			this.limit = Math.min(MAX_GIT_COMMITS, this.limit * 2);
			await this.reload();
		}
	}

	/** Wczytuje ponownie tyle commitów, ile widać. Liczy się tylko ostatnie wywołanie. */
	async reload(): Promise<void> {
		const request = (this.latest = Symbol('historia'));
		this.didChange();
		try {
			const { commits, isIncomplete } = await this.load(this.limit);
			if (this.latest === request) {
				this.loaded = commits;
				this.hasMoreOnServer = isIncomplete;
				this.failure = undefined;
			}
		} catch (error) {
			if (this.latest === request) {
				this.failure = (error as Error).message;
			}
		}
		if (this.latest === request) {
			this.latest = undefined;
			this.didChange();
		}
	}
}
