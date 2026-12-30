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
 * Kopie treści, której nie udało się zapisać w pliku docelowym.
 *
 * VS Code zapisuje plik w miejscu, dzięki czemu zachowuje właściciela, uprawnienia, dowiązania i atrybuty SELinux.
 * Przerwany zapis zostawiłby jednak ucięty plik, więc na czas zapisu trzymamy tu jego pełną nową treść.
 */
export class RecoveryStore {
	/** Wpisy, które właśnie zapisuje ten proces. */
	private readonly active = new Set<string>();
	/** Nazwa kontenera jest losowa, więc odróżnia też kolejne kontenery z tym samym katalogiem danych. */
	private readonly host = encodeURIComponent(os.hostname());

	constructor(private readonly directory: string) {}

	/** Zwraca funkcję usuwającą kopię. */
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
			// Bez nazwy pliku kopia nie była gotowa, więc oryginał nie został jeszcze ruszony.
			if (file === undefined) {
				await fs.rm(target, { recursive: true, force: true });
				continue;
			}
			recovered.push({ file, copy: path.join(target, CONTENT_FILE) });
		}
		return recovered;
	}

	/** Odróżnia trwający zapis, także innego serwera na tym komputerze, od pozostałości. */
	private isBeingSaved(name: string): boolean {
		const pid = Number.parseInt(name, 10),
			host = name.split('@')[1];
		if (host !== this.host) {
			// Numer procesu z innego komputera lub poprzedniego kontenera nic tu nie znaczy.
			return false;
		}
		// Po restarcie kontenera serwer dostaje zwykle ten sam numer co poprzednio.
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
