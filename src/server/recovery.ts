import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { RecoveredFile } from '../shared/protocol.js';

const PENDING = 'pending',
	SHOWN = 'shown';
const CONTENT_FILE = 'content',
	PATH_FILE = 'path';

/**
 * Copies of content that could not be saved in the target file.
 *
 * VS Code saves a file in place, which keeps the owner, permissions, links and SELinux attributes. An interrupted save would leave a
 * truncated file, though, so for the time of saving we keep its full new content here.
 */
export class RecoveryStore {
	/** Entries that this process is writing right now. */
	private readonly active = new Set<string>();
	/** A container's name is random, so it also tells apart successive containers with the same data folder. */
	private readonly host = encodeURIComponent(os.hostname());

	constructor(private readonly directory: string) {}

	/** Returns a function that removes the copy. */
	async add(file: string, content: Uint8Array): Promise<() => Promise<void>> {
		const name = `${process.pid}-${randomUUID()}@${this.host}`,
			entry = path.join(this.directory, PENDING, name);
		const remove = async (): Promise<void> => {
			await fs.rm(entry, { recursive: true, force: true });
			this.active.delete(name);
		};
		this.active.add(name);
		try {
			await fs.mkdir(entry, { recursive: true, mode: 0o700 });
			await writeSynced(path.join(entry, CONTENT_FILE), content);
			await writeSynced(path.join(entry, PATH_FILE), Buffer.from(file));
		} catch (error) {
			await remove();
			throw error;
		}
		return remove;
	}

	async take(): Promise<RecoveredFile[]> {
		const pending = path.join(this.directory, PENDING),
			shown = path.join(this.directory, SHOWN);
		const recovered: RecoveredFile[] = [];
		for (const name of await readdirIfExists(pending)) {
			if (this.isBeingSaved(name)) {
				continue;
			}
			await fs.mkdir(shown, { recursive: true, mode: 0o700 });
			const target = path.join(shown, name);
			await fs.rename(path.join(pending, name), target);
			const file = await fs.readFile(path.join(target, PATH_FILE), 'utf8').catch(() => undefined);
			// Without a file name the copy was not ready, so the original has not been touched yet.
			if (file === undefined) {
				await fs.rm(target, { recursive: true, force: true });
				continue;
			}
			recovered.push({ file, copy: path.join(target, CONTENT_FILE) });
		}
		return recovered;
	}

	/** Tells a save in progress, also by another server on this computer, from a leftover. */
	private isBeingSaved(name: string): boolean {
		const pid = Number.parseInt(name, 10),
			host = name.split('@')[1];
		if (host !== this.host) {
			// A process number from another computer or a previous container means nothing here.
			return false;
		}
		// After a container restart the server usually gets the same number as before.
		return pid === process.pid ? this.active.has(name) : isRunning(pid);
	}
}

async function writeSynced(file: string, content: Uint8Array): Promise<void> {
	const handle = await fs.open(file, 'wx', 0o600);
	try {
		await handle.writeFile(content);
		await handle.sync();
	} finally {
		await handle.close();
	}
}

async function readdirIfExists(directory: string): Promise<string[]> {
	try {
		return await fs.readdir(directory);
	} catch (error) {
		if (error.code === 'ENOENT') {
			return [];
		}
		throw error;
	}
}

function isRunning(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return error.code === 'EPERM';
	}
}
