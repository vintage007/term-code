/** Writes `load.html`: charts of the load, in one file that opens in a browser without a network. `scripts/build-soak.mjs` builds its template. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Sample } from './journal.js';
import type { Limits, Load } from './load.js';

export const LOAD_PAGE = 'load.html';
const TEMPLATE = path.join(import.meta.dirname, LOAD_PAGE);
/** Stands in `page/page.html` where the page reads its data. */
const PLACEHOLDER = "'DATA'";

export type LoadSample = Sample & { readonly load: Load };

export interface PageData {
	readonly description: Readonly<Record<string, string | number>>;
	/** The time of the start of the tester. */
	readonly started: string;
	readonly limits: Limits;
	readonly samples: readonly LoadSample[];
}

export function writeLoadPage(folder: string, data: PageData): void {
	// `<` could end the script. A function, because `$` in a text means something in a replacement.
	const json = JSON.stringify(data).replaceAll('<', '\\u003c'),
		file = path.join(folder, LOAD_PAGE);
	fs.writeFileSync(
		`${file}.new`,
		fs.readFileSync(TEMPLATE, 'utf8').replace(PLACEHOLDER, () => json),
	);
	fs.renameSync(`${file}.new`, file);
}
