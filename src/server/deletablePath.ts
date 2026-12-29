import * as path from 'node:path';

/**
 * Ścieżka, którą wolno usunąć razem z zawartością. Bez ukośnika na końcu, bo ten wskazywałby katalog docelowy zamiast
 * dowiązania. Odmawia dla katalogu głównego, niezależnie od tego, co przysłał klient.
 */
export function deletablePath(filePath: string): string {
	const file = path.resolve(filePath);
	if (file === path.dirname(file)) {
		throw new Error('The root folder cannot be deleted');
	}
	return file;
}
