import * as fs from 'node:fs';
import * as path from 'node:path';

const FILE_BYTES = 40 * 1024 * 1024,
	LINKS = 2_000;

/** Katalog, którego przeszukanie trwa wiele sekund, a na dysku zajmuje tyle co jeden plik. */
export function createSlowFolder(folder: string): void {
	fs.mkdirSync(folder);
	const first = path.join(folder, '0.txt');
	fs.writeFileSync(first, Buffer.alloc(FILE_BYTES, 'x'));
	for (let i = 1; i < LINKS; i++) {
		fs.linkSync(first, path.join(folder, `${i}.txt`));
	}
}
