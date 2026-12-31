import { posix } from 'node:path';
import { isValidBasename } from '../../upstream/fileNames.js';

export interface NameProblem {
	readonly message: string;
	/** A warning does not prevent confirming the name. */
	readonly isError: boolean;
}

const MAX_SHOWN_NAME_LENGTH = 255;
const isWindows = false;

/**
 * Checks a name typed in the Explorer. The rules and texts are from `validateFileName` in `fileActions.ts` from VS Code, which cannot be
 * loaded without a browser. A slash is allowed: `a/b.txt` also creates the folder.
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

/** The name without tabs at the edges and slashes at the end. */
export const cleanFileName = (typed: string): string => typed.replace(/^\t+|\t+$/g, '').replace(/[\\/]+$/, '');

/** A larger number could stop growing after adding one. */
const MAX_COPY_NUMBER = 2 ** 30;

/**
 * The next name of a copy: `a.txt`, `a copy.txt`, `a copy 2.txt`. Corresponds to `incrementFileName` in the `simple` variant, the default
 * in VS Code, from the file `fileActions.ts`, which cannot be loaded without a browser.
 */
export function nextCopyName(name: string, isDirectory: boolean): string {
	const extension = isDirectory ? '' : posix.extname(name),
		stem = posix.basename(name, extension),
		[, base, number = '1'] = /^(.+ copy)(?: (\d+))?$/.exec(stem) ?? [];
	if (!base || Number(number) >= MAX_COPY_NUMBER) {
		return `${stem} copy${extension}`;
	}
	return Number(number) === 0 ? base + extension : `${base} ${Number(number) + 1}${extension}`;
}

const error = (message: string): NameProblem => ({ message, isError: true });
