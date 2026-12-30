import * as path from 'node:path';

/**
 * Replaces `vs/base/node/ripgrep.ts`. The original looks for the program in `node_modules`, which the term-code package does not have;
 * `build.mjs` copies the program for the platform being built next to the server.
 */
export async function rgDiskPath(): Promise<string> {
	return path.join(import.meta.dirname, 'bin', 'rg');
}
