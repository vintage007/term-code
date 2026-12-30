import type { GitCommit, GitCommits } from '../../shared/protocol.js';
import { GIT_HISTORY_PAGE, MAX_GIT_COMMITS } from '../../shared/limits.js';

/**
 * History loaded piece by piece. The next piece replaces the whole previous one, because the branch may have moved in the meantime, and is
 * twice as large, so that scrolling a long history does not keep asking the server.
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
	/** The reason why the history could not be loaded. */
	get error(): string | undefined {
		return this.failure;
	}
	/** More older commits can be loaded. */
	get hasMore(): boolean {
		return this.hasMoreOnServer && this.limit < MAX_GIT_COMMITS;
	}
	/** There are older commits, but the history does not reach any further. */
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

	/** Reloads as many commits as are visible. Only the last call counts. */
	async reload(): Promise<void> {
		const request = (this.latest = Symbol('history'));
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
