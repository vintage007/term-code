import { isValidBasename } from '../../upstream/fileNames.js';

export interface NameProblem {
	readonly message: string;
	/** Ostrzeżenie nie przeszkadza w zatwierdzeniu nazwy. */
	readonly isError: boolean;
}

const MAX_SHOWN_NAME_LENGTH = 255;
const isWindows = false;

/**
 * Sprawdza nazwę wpisaną w eksploratorze. Reguły i teksty są z `validateFileName` w `fileActions.ts` z VS Code, którego nie
 * da się wczytać bez przeglądarki. Ukośnik jest dozwolony: `a/b.txt` tworzy także katalog.
 */
export function validateFileName(typed: string, isTaken: (name: string) => boolean): NameProblem | undefined {
	const name = cleanFileName(typed);
	if (!name.trim()) {
		return error('A file or folder name must be provided.');
	}
	if (/^[\\/]/.test(name)) {
		return error('A file or folder name cannot start with a slash.');
	}
	if (isTaken(name)) {
		return error(`A file or folder '${name}' already exists at this location. Please choose a different name.`);
	}
	const parts = name.split(/[\\/]/).filter(Boolean);
	if (parts.some(part => !isValidBasename(part, isWindows))) {
		const shown = name.length > MAX_SHOWN_NAME_LENGTH ? `${name.slice(0, MAX_SHOWN_NAME_LENGTH)}...` : name;
		return error(`The name '${shown}' is not valid as a file or folder name. Please choose a different name.`);
	}
	return parts.some(part => part !== part.trim())
		? { message: 'Leading or trailing whitespace detected in file or folder name.', isError: false }
		: undefined;
}

/** Nazwa bez tabulatorów na brzegach i ukośników na końcu. */
export const cleanFileName = (typed: string): string => typed.replace(/^\t+|\t+$/g, '').replace(/[\\/]+$/, '');

const error = (message: string): NameProblem => ({ message, isError: true });
