import * as path from 'node:path';

/**
 * A path that may be deleted together with its contents. Without a slash at the end, because it would point to the target folder instead of
 * the link. Refuses the root folder, no matter what the client sent.
 */
export function deletablePath(filePath: string): string {
	const file = path.resolve(filePath);
	if (file === path.dirname(file)) {
		throw new Error('The root folder cannot be deleted');
	}
	return file;
}
