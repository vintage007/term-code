import type { GitChange, GitFileChange } from '../../shared/protocol.js';
import type { URI } from '../../upstream/editor.js';
import type { DiffSource } from '../diff/diffEditor.js';
import { nameOf as fileName, readTextFile, type TextDocument } from '../editor/document.js';
import type { IFileService } from '../../upstream/remote.js';
import { keyOfChange, type CommitRange } from './commitList.js';
import { comparisonFor, createCommitDiff, createGitDiff, diffKey } from './gitDiff.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';

/** Znaczniki nierozwiązanego konfliktu, jak w VS Code. */
const CONFLICT_MARKER = /^(?:<{7}\s|={7}$|>{7}\s)/m;

const COMPLETED = { rebase: 'Rebase completed', cherryPick: 'Cherry pick completed', revert: 'Revert completed' } as const;

/** Które zmiany zatwierdzić. `smart` bierze wybrane, a gdy żadnych nie wybrano, pyta o wszystkie. */
export type CommitScope = 'smart' | 'staged' | 'all';

export interface GitActionsHost {
	readonly files: IFileService;
	documents(): readonly TextDocument[];
	save(document: TextDocument): Promise<boolean>;
	openFile(uri: URI, moveFocus: boolean): Promise<unknown>;
	/** Wczytuje plik na potrzeby porównania, bez własnej karty. */
	openDocument(uri: URI): Promise<TextDocument | undefined>;
	/** Przechodzi do karty z porównaniem, o ile jest otwarta. */
	showDiff(key: string, moveFocus: boolean): boolean;
	openDiff(source: DiffSource, moveFocus: boolean): Promise<void>;
	ask(question: messages.Question): Promise<string | undefined>;
	/** Następne klawisze czekają na wynik, bo dotyczą już zmienionej listy. */
	navigate<T>(change: Promise<T>): Promise<T>;
	notify(message: string): void;
	showStatus(message: string): void;
}

/** Działania na zmianach. Pytania i kolejność kroków są takie jak w `commands.ts` z rozszerzenia Git w VS Code. */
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

	/** Pokazuje, co w pliku zmienił commit z historii. */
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
	 * Zwraca `true`, gdy commit powstał. `requireMessage` prosi o opis i zwraca go, o ile jest. Rebase, cherry-pick i revert
	 * wstrzymane przez konflikt kończy z opisem, który ma już dany commit, jak VS Code przy rebase.
	 */
	async commit(scope: CommitScope, requireMessage: () => string | undefined): Promise<boolean> {
		// Lista na ekranie mogła powstać, zanim ktoś zmienił pliki.
		await this.repository.refresh();
		if (!this.repository.status || !(await this.saveBeforeCommit(scope))) {
			return false;
		}
		const { changes, operation } = this.repository.status,
			isMerging = operation === 'merge';
		if (operation && !isMerging) {
			await this.repository.continueOperation();
			this.host.showStatus(COMPLETED[operation]);
			return false;
		}
		const hasStaged = changes.some(({ group }) => group === 'index'),
			hasUnstaged = changes.some(({ group }) => group === 'workingTree');
		if (!(hasStaged || isMerging || (hasUnstaged && scope !== 'staged'))) {
			this.host.notify(messages.NO_CHANGES);
			return false;
		}
		const isEverything = scope === 'all' || (!hasStaged && !isMerging);
		if (isEverything && scope === 'smart' && !(await this.host.ask(messages.COMMIT_ALL_QUESTION))) {
			return false;
		}
		const message = requireMessage();
		if (!message) {
			return false;
		}
		await this.repository.commit(message, isEverything);
		this.host.showStatus(`Committed: ${message.split('\n')[0]}`);
		return true;
	}

	/** Pyta o niezapisane pliki, bo Git zatwierdza to, co jest na dysku. Zwraca `false`, gdy użytkownik zrezygnował. */
	private async saveBeforeCommit(scope: CommitScope): Promise<boolean> {
		const isStaged = (document: TextDocument): boolean => this.repository.changesIn(document.uri).some(({ group }) => group === 'index');
		const root = `${this.repository.uriOf('').path.replace(/\/$/, '')}/`,
			isPartial = scope !== 'all' && this.repository.status?.changes.some(({ group }) => group === 'index');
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
		// Plik wybrany już do commita trzeba wybrać jeszcze raz, żeby commit objął to, co właśnie zapisano.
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
