import * as path from 'node:path';

/**
 * Zastępuje `vs/base/node/ripgrep.ts`. Oryginał szuka programu w `node_modules`, a paczka term-code ich nie ma;
 * `build.mjs` kopiuje program dla budowanej platformy obok serwera.
 */
export async function rgDiskPath(): Promise<string> {
	return path.join(import.meta.dirname, 'bin', 'rg');
}
