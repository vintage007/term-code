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

export interface CommitOptions {
	readonly scope: CommitScope;
	/** Poprawia ostatni commit, zamiast tworzyć następny. */
	readonly isAmend?: boolean;
	/** Pyta o nazwę gałęzi i tworzy ją tuż przed commitem. */
	readonly onNewBranch?: boolean;
}

/** Opis commita wpisany w widoku. */
export interface CommitDescription {
	/** Może być pusty. */
	read(): string;
	/** Gdy opis jest pusty, prosi o niego i nic nie zwraca. */
	require(): string | undefined;
}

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
	/** Pyta o nazwę i tworzy gałąź w bieżącym miejscu. Zwraca `false`, gdy użytkownik zrezygnował. */
	createBranch(): Promise<boolean>;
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
	 * Zwraca `true`, gdy commit powstał. Rebase, cherry-pick i revert wstrzymane przez konflikt kończy z opisem, który ma już
	 * dany commit, jak VS Code przy rebase.
	 */
	async commit({ scope, isAmend = false, onNewBranch = false }: CommitOptions, description: CommitDescription): Promise<boolean> {
		// Lista na ekranie mogła powstać, zanim ktoś zmienił pliki.
		await this.repository.refresh();
		if (!this.repository.status) {
			return false;
		}
		const { operation } = this.repository.status;
		if (operation && (isAmend || onNewBranch)) {
			// Przy tworzeniu gałęzi Git po cichu zapomina o scalaniu, a w trakcie rebase poprawiłby inny commit.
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
		// Poprawiany commit ma już opis, więc pusty tekst go zostawia. Bez żadnych zmian nie byłoby wtedy czego poprawiać.
		const message = isAmend && included !== 'none' ? description.read() : description.require();
		if (message === undefined || (onNewBranch && !(await this.host.createBranch()))) {
			return false;
		}
		await this.repository.commit({ message: message || undefined, all: included === 'all', amend: isAmend });
		this.host.showStatus(message ? `${isAmend ? 'Amended' : 'Committed'}: ${messages.subjectOf(message)}` : 'Amended the last commit');
		return true;
	}

	/** Co obejmie nowy commit. Bez wyniku nie ma czego zatwierdzić albo użytkownik zrezygnował. */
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
	/** Co dołączy do ostatniego commita. `none` oznacza zmianę samego opisu, a brak wyniku rezygnację. */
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

	/** Pyta o niezapisane pliki, bo Git zatwierdza to, co jest na dysku. Zwraca `false`, gdy użytkownik zrezygnował. */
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
