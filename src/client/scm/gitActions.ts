import type { GitChange, GitFileChange } from '../../shared/protocol.js';
import type { URI } from '../../upstream/editor.js';
import type { DiffSource } from '../diff/diffEditor.js';
import { nameOf as fileName, readTextFile, type TextDocument } from '../editor/document.js';
import type { IFileService } from '../../upstream/remote.js';
import { keyOfChange, type CommitRange } from './commitList.js';
import { comparisonFor, createCommitDiff, createGitDiff, diffKey } from './gitDiff.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';

/** Markers of an unresolved conflict, as in VS Code. */
const CONFLICT_MARKER = /^(?:<{7}\s|={7}$|>{7}\s)/m;

const COMPLETED = { rebase: 'Rebase completed', cherryPick: 'Cherry pick completed', revert: 'Revert completed' } as const;

/** Which changes to commit. `smart` takes the staged ones, and when none are staged, asks about all of them. */
export type CommitScope = 'smart' | 'staged' | 'all';

export interface CommitOptions {
	readonly scope: CommitScope;
	/** Amends the last commit instead of creating another. */
	readonly isAmend?: boolean;
	/** Asks for a branch name and creates the branch right before the commit. */
	readonly onNewBranch?: boolean;
}

/** The commit message typed in the view. */
export interface CommitDescription {
	/** May be empty. */
	read(): string;
	/** When the message is empty, asks for one and returns nothing. */
	require(): string | undefined;
}

export interface GitActionsHost {
	readonly files: IFileService;
	documents(): readonly TextDocument[];
	save(document: TextDocument): Promise<boolean>;
	openFile(uri: URI, moveFocus: boolean): Promise<unknown>;
	/** Loads a file for a comparison, without a tab of its own. */
	openDocument(uri: URI): Promise<TextDocument | undefined>;
	/** Goes to the tab with the comparison, if it is open. */
	showDiff(key: string, moveFocus: boolean): boolean;
	openDiff(source: DiffSource, moveFocus: boolean): Promise<void>;
	ask(question: messages.Question): Promise<string | undefined>;
	/** Asks for a name and creates a branch at the current place. Returns `false` when the user canceled. */
	createBranch(): Promise<boolean>;
	/** The following keys wait for the result, because they already concern the changed list. */
	navigate<T>(change: Promise<T>): Promise<T>;
	notify(message: string): void;
	showStatus(message: string): void;
}

/** Actions on changes. The questions and the order of steps are as in `commands.ts` from the Git extension in VS Code. */
export class GitActions {
	constructor(
		private readonly repository: GitRepository,
		private readonly host: GitActionsHost,
	) {}

	async openChange(change: GitChange, moveFocus: boolean): Promise<void> {
		const comparison = comparisonFor(change);
		if (!comparison) {
			await this.openFile(change, moveFocus);
			return;
		}
		if (this.host.showDiff(diffKey(change), moveFocus)) {
			return;
		}
		const source = await createGitDiff(this.repository, change, comparison, uri => this.host.openDocument(uri));
		if (source) {
			await this.host.openDiff(source, moveFocus);
		}
	}

	/** Shows what a commit from the history changed in the file. */
	async openCommitChange(range: CommitRange, change: GitFileChange, moveFocus: boolean): Promise<void> {
		if (!this.host.showDiff(keyOfChange(range, change), moveFocus)) {
			await this.host.openDiff(await createCommitDiff(this.repository, range, change), moveFocus);
		}
	}

	async openFile(change: GitChange, moveFocus: boolean): Promise<void> {
		await this.host.openFile(this.repository.uriOf(change.path), moveFocus);
	}

	async stage(changes: readonly GitChange[]): Promise<void> {
		const conflicts = changes.filter(({ group }) => group === 'merge'),
			deletions = conflicts.filter(({ type }) => type === 'deletedByUs' || type === 'deletedByThem'),
			unresolved: GitChange[] = [];
		for (const change of conflicts.filter(conflict => !deletions.includes(conflict))) {
			if (await this.hasConflictMarkers(change)) {
				unresolved.push(change);
			}
		}
		if (unresolved.length && !(await this.host.ask(messages.stageConflictsQuestion(unresolved)))) {
			return;
		}
		const removed: GitChange[] = [];
		for (const change of deletions) {
			const answer = await this.host.ask(messages.deletionQuestion(change));
			if (!answer) {
				return;
			}
			if (answer === messages.DELETE_FILE) {
				removed.push(change);
			}
		}
		if (removed.length) {
			await this.host.navigate(this.repository.remove(removed));
		}
		await this.host.navigate(this.repository.stage(changes.filter(change => change.group !== 'index' && !removed.includes(change))));
	}

	unstage(changes: readonly GitChange[]): Promise<void> {
		return this.host.navigate(this.repository.unstage(changes.filter(({ group }) => group === 'index')));
	}

	async discard(changes: readonly GitChange[]): Promise<void> {
		const candidates = changes.filter(({ group }) => group === 'workingTree'),
			untracked = candidates.filter(({ type }) => type === 'untracked'),
			tracked = candidates.filter(({ type }) => type !== 'untracked');
		if (!candidates.length) {
			return;
		}
		const answer = await this.host.ask(messages.discardQuestion(tracked, untracked));
		if (answer) {
			await this.host.navigate(this.repository.discard(answer === messages.DISCARD_TRACKED ? tracked : candidates));
		}
	}

	/**
	 * Returns `true` when the commit was made. Finishes a rebase, cherry-pick or revert held up by a conflict with the message that the
	 * commit already has, as VS Code does for a rebase.
	 */
	async commit({ scope, isAmend = false, onNewBranch = false }: CommitOptions, description: CommitDescription): Promise<boolean> {
		// The list on the screen may have been made before someone changed the files.
		await this.repository.refresh();
		if (!this.repository.status) {
			return false;
		}
		const { operation } = this.repository.status;
		if (operation && (isAmend || onNewBranch)) {
			// When creating a branch, Git silently forgets about a merge, and during a rebase it would amend a different commit.
			this.host.notify(messages.finishFirst(operation));
			return false;
		}
		if (!(await this.saveBeforeCommit(scope))) {
			return false;
		}
		if (operation && operation !== 'merge') {
			await this.repository.continueOperation();
			this.host.showStatus(COMPLETED[operation]);
			return false;
		}
		const included = await (isAmend ? this.changesToAmend(description.read() !== '') : this.changesToCommit(scope));
		if (!included) {
			return false;
		}
		// The amended commit already has a message, so empty text keeps it. Without any changes there would then be nothing to amend.
		const message = isAmend && included !== 'none' ? description.read() : description.require();
		if (message === undefined || (onNewBranch && !(await this.host.createBranch()))) {
			return false;
		}
		await this.repository.commit({ message: message || undefined, all: included === 'all', amend: isAmend });
		this.host.showStatus(message ? `${isAmend ? 'Amended' : 'Committed'}: ${messages.subjectOf(message)}` : 'Amended the last commit');
		return true;
	}

	/** What the new commit will include. Without a result there is nothing to commit or the user canceled. */
	private async changesToCommit(scope: CommitScope): Promise<'staged' | 'all' | undefined> {
		const isReady = this.hasChanges('index') || this.repository.status?.operation === 'merge';
		if (!isReady && (scope === 'staged' || !this.hasChanges('workingTree'))) {
			this.host.notify(messages.NO_CHANGES);
			return undefined;
		}
		if (scope === 'all') {
			return 'all';
		}
		return isReady ? 'staged' : (await this.host.ask(messages.COMMIT_ALL_QUESTION)) ? 'all' : undefined;
	}
	/** What will be added to the last commit. `none` means changing only the message, and no result means that the user canceled. */
	private async changesToAmend(hasMessage: boolean): Promise<'staged' | 'all' | 'none' | undefined> {
		if (this.hasChanges('index')) {
			return 'staged';
		}
		if (!this.hasChanges('workingTree')) {
			return 'none';
		}
		const answer = await this.host.ask(messages.amendAllQuestion(hasMessage));
		return answer === messages.MESSAGE_ONLY ? 'none' : answer ? 'all' : undefined;
	}
	private hasChanges(group: GitChange['group']): boolean {
		return this.repository.status?.changes.some(change => change.group === group) ?? false;
	}

	/** Asks about unsaved files, because Git commits what is on disk. Returns `false` when the user canceled. */
	private async saveBeforeCommit(scope: CommitScope): Promise<boolean> {
		const isStaged = (document: TextDocument): boolean => this.repository.changesIn(document.uri).some(({ group }) => group === 'index');
		const root = `${this.repository.uriOf('').path.replace(/\/$/, '')}/`,
			isPartial = scope !== 'all' && this.hasChanges('index');
		const unsaved = this.host
			.documents()
			.filter(document => document.isDirty && !document.isUntitled && document.uri.path.startsWith(root))
			.filter(document => !isPartial || isStaged(document));
		if (!unsaved.length) {
			return true;
		}
		const answer = await this.host.ask(messages.unsavedQuestion(unsaved.map(({ uri }) => fileName(uri))));
		if (answer !== messages.SAVE_AND_COMMIT) {
			return answer === messages.COMMIT;
		}
		for (const document of unsaved) {
			if (!(await this.host.save(document))) {
				return false;
			}
		}
		// A file that is already staged must be staged again, so that the commit includes what was just saved.
		await this.repository.stage(unsaved.filter(isStaged).flatMap(({ uri }) => this.repository.changesIn(uri).slice(0, 1)));
		await this.repository.refresh();
		return true;
	}

	private async hasConflictMarkers({ type, path }: GitChange): Promise<boolean> {
		if (type !== 'bothModified' && type !== 'bothAdded') {
			return true;
		}
		const { text } = await readTextFile(this.repository.uriOf(path), this.host.files);
		return CONFLICT_MARKER.test(text);
	}
}
