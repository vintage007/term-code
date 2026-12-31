/** Reads what the program adds to its own logs. */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** How many of the last entries go to the description of a failure. */
const MAX_RECENT = 150;

export class ProgramLog {
	private readonly read = new Map<string, number>();
	private recent: string[] = [];

	constructor(readonly folder: string) {}

	/** Entries added since the last call. A new file has its own number of read bytes. */
	take(): string[] {
		const entries: string[] = [];
		for (const name of fs.existsSync(this.folder) ? fs.readdirSync(this.folder).sort() : []) {
			const file = path.join(this.folder, name),
				start = this.read.get(name) ?? 0,
				{ size } = fs.statSync(file);
			if (size > start) {
				const content = Buffer.alloc(size - start),
					descriptor = fs.openSync(file, 'r');
				fs.readSync(descriptor, content, 0, content.length, start);
				fs.closeSync(descriptor);
				// The last line may be written at this very moment.
				const end = content.lastIndexOf('\n') + 1;
				this.read.set(name, start + end);
				entries.push(...content.subarray(0, end).toString().split('\n').filter(Boolean));
			}
		}
		this.recent = [...this.recent, ...entries].slice(-MAX_RECENT);
		return entries;
	}

	/** The last entries, in the order of time. */
	get tail(): string {
		const time = (entry: string): string => entry.slice(0, '2026-12-31T20:30:05.123+01:00'.length);
		return this.recent.toSorted((a, b) => time(a).localeCompare(time(b))).join('\n');
	}

	get sizeMB(): number {
		const bytes = fs.readdirSync(this.folder).reduce((sum, name) => sum + fs.statSync(path.join(this.folder, name)).size, 0);
		return Math.round(bytes / 2 ** 20);
	}
}
