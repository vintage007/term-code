import type { GitChange } from '../../shared/protocol.js';

/** Teksty z rozszerzenia Git w VS Code (`commands.ts`), jeśli komentarz nie mówi inaczej. */
export interface Question {
	readonly message: string;
	readonly detail: string;
	/** Odpowiedzi, które coś robią. Ostatnim przyciskiem jest zawsze `Cancel`. */
	readonly answers: readonly string[];
}

export const CANCEL = 'Cancel',
	YES = 'Yes',
	DELETE_FILE = 'Delete File',
	DISCARD_TRACKED = 'Discard Tracked Files',
	SAVE_AND_COMMIT = 'Save All & Commit Changes',
	COMMIT = 'Commit Changes';
const IRREVERSIBLE = 'This is IRREVERSIBLE!';

export const NO_CHANGES = 'There are no changes to commit.';
export const NO_MESSAGE = 'Please provide a commit message';
export const tooManyChanges = (count: number): string => `There are too many changes. Only the first ${count} are listed.`;

export const nameOf = ({ path }: GitChange): string => path.slice(path.lastIndexOf('/') + 1);
const plural = (count: number, one: string, many: string): string => (count === 1 ? one : many);

/** Odrzucenie zmian: pliki spoza repozytorium znikają z dysku, a pozostałe wracają do poprzedniej wersji. */
export function discardQuestion(tracked: readonly GitChange[], untracked: readonly GitChange[]): Question {
	const count = tracked.length + untracked.length;
	if (tracked.length && untracked.length) {
		return {
			message: `${deleteMessage(untracked)} ${discardMessage(tracked)}`,
			detail: `${IRREVERSIBLE} Your current working set will be FOREVER LOST if you proceed.`,
			// Krócej niż w VS Code, żeby wszystkie przyciski zmieściły się w oknie.
			answers: [DISCARD_TRACKED, `Discard All ${count} Files`],
		};
	}
	if (untracked.length) {
		return {
			message: deleteMessage(untracked),
			detail: `${IRREVERSIBLE} ${plural(count, 'This file', 'These files')} will be FOREVER LOST if you proceed.`,
			answers: [plural(count, DELETE_FILE, `Delete All ${count} Files`)],
		};
	}
	if (tracked.every(({ type }) => type === 'deleted')) {
		return {
			message: `Are you sure you want to restore ${plural(count, `'${nameOf(tracked[0]!)}'`, `ALL ${count} files`)}?`,
			detail: '',
			answers: [plural(count, 'Restore File', `Restore All ${count} Files`)],
		};
	}
	return {
		message: discardMessage(tracked),
		// VS Code ostrzega dopiero przy kilku plikach, choć jednego też nie da się odzyskać.
		detail: `${IRREVERSIBLE} Your changes will be FOREVER LOST if you proceed.`,
		answers: [plural(count, 'Discard File', `Discard All ${count} Files`)],
	};
}

const deleteMessage = (untracked: readonly GitChange[]): string =>
	`Are you sure you want to DELETE the ${plural(untracked.length, `following untracked file: '${nameOf(untracked[0]!)}'`, `${untracked.length} untracked files`)}?`;
const discardMessage = (tracked: readonly GitChange[]): string =>
	`Are you sure you want to discard ${plural(tracked.length, `changes in '${nameOf(tracked[0]!)}'`, `ALL changes in ${tracked.length} files`)}?`;

export const stageConflictsQuestion = (unresolved: readonly GitChange[]): Question => ({
	message: `Are you sure you want to stage ${plural(unresolved.length, `'${nameOf(unresolved[0]!)}'`, `${unresolved.length} files`)} with merge conflicts?`,
	detail: '',
	answers: [YES],
});

/** Jedna strona usunęła plik, a druga go zmieniła. */
export function deletionQuestion(change: GitChange): Question {
	const isTheirs = change.type === 'deletedByThem';
	return {
		message: `File '${nameOf(change)}' was deleted by ${isTheirs ? 'them' : 'us'} and modified by ${isTheirs ? 'us' : 'them'}.`,
		detail: 'What would you like to do?',
		answers: [`Keep ${isTheirs ? 'Our' : 'Their'} Version`, DELETE_FILE],
	};
}

export const unsavedQuestion = (names: readonly string[]): Question => ({
	message: plural(
		names.length,
		`The following file has unsaved changes which won't be included in the commit if you proceed: ${names[0]}.`,
		`There are ${names.length} unsaved files.`,
	),
	detail: `Would you like to save ${plural(names.length, 'it', 'them')} before committing?`,
	answers: [SAVE_AND_COMMIT, COMMIT],
});

export const COMMIT_ALL_QUESTION: Question = {
	message: 'There are no staged changes to commit.',
	detail: 'Would you like to stage all your changes and commit them directly?',
	answers: [YES],
};

/** Co widać zamiast listy zmian. */
export const STATES = {
	noFolder: 'In order to use Git features, you can open a folder containing a Git repository.',
	loading: 'Scanning folder for Git repositories...',
	missing: 'Install Git, a popular source control system, to track code changes and collaborate with others.',
	none: "The folder currently open doesn't have a Git repository.",
	// Pytanie i przycisk są z Workspace Trust, a powód opisujemy sami, bo zaufanie włącza u nas tylko Git.
	untrusted: 'Do you trust the authors of the files in this repository? Its settings can make Git run programs on this computer.',
} as const;
export const TRUST = 'Yes, I trust the authors';
