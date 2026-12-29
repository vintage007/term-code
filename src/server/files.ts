import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
	AbstractDiskFileSystemProviderChannel,
	AbstractSessionFileWatcher,
	createURITransformer,
	DiskFileSystemProvider,
	URI,
	type Emitter,
	type IEnvironmentService,
	type IFileChange,
	type IFileDeleteOptions,
	type IFileOverwriteOptions,
	type IFileWriteOptions,
	type ILogService,
	type ISessionFileWatcher,
	type IURITransformer,
	type RemoteAgentConnectionContext,
	type UriComponents,
} from '../upstream/server.js';
import { deletablePath } from './deletablePath.js';
import type { RecoveryStore } from './recovery.js';

/** Tyle razy próbujemy usunąć katalog, w którym w tym czasie powstają pliki. Tak samo jak VS Code. */
const DELETE_RETRIES = 3;
/** `setuid` i `setgid`: program działa z uprawnieniami właściciela albo grupy pliku. */
const SET_ID_BITS = 0o6000,
	PERMISSION_BITS = 0o777;
const OUT_OF_SPACE = new Set(['ENOSPC', 'EDQUOT']);

/**
 * Dostęp do dysku z VS Code, uzupełniony o kopię na czas zapisu, bezpieczne kopiowanie oraz przenoszenie i usuwanie bez
 * śladu we wspólnym `/tmp`.
 */
export class RecoverableFileSystemProvider extends DiskFileSystemProvider {
	private readonly pending = new Set<Promise<void>>();

	constructor(
		log: ILogService,
		private readonly recovery: RecoveryStore,
		/** Nowe pliki w tym katalogu może czytać tylko użytkownik. */
		private readonly privateDirectory: string,
	) {
		super(log);
	}

	override writeFile(resource: URI, content: Uint8Array, options: IFileWriteOptions): Promise<void> {
		return this.track(this.writeWithCopy(resource, content, options));
	}

	/**
	 * Oryginał przenosi katalog do wspólnego `/tmp`, a kasuje go w tle. Treść byłaby tam widoczna dla innych, a po
	 * zakończeniu programu zostałaby na dysku. Dowiązanie znika samo, bez katalogu, na który wskazuje.
	 */
	override delete(resource: URI, options: IFileDeleteOptions): Promise<void> {
		return options.recursive ? this.track(deleteInPlace(this.toFilePath(resource))) : super.delete(resource, options);
	}

	override rename(from: URI, to: URI, options: IFileOverwriteOptions): Promise<void> {
		return this.track(this.move(from, to, options));
	}

	/** Oryginał zawiesza serwer na nazwanym potoku, a przerwany zostawia niepełną kopię, która wygląda na gotową. */
	override copy(from: URI, to: URI): Promise<void> {
		return this.track(copyWhole(this.toFilePath(from), this.toFilePath(to), { preserveTimestamps: false }));
	}

	async whenIdle(): Promise<void> {
		while (this.pending.size) {
			await Promise.all(this.pending);
		}
	}

	/** Serwer nie skończy pracy przed tą operacją. */
	private track(operation: Promise<void>): Promise<void> {
		const settled = operation.then(
			() => undefined,
			() => undefined,
		);
		this.pending.add(settled);
		void settled.then(() => this.pending.delete(settled));
		return operation;
	}

	/**
	 * Oryginał przy przenoszeniu na inny dysk kopiuje to, na co wskazują dowiązania, gubi zerwane, a źródło przenosi do
	 * wspólnego `/tmp`.
	 */
	private async move(from: URI, to: URI, options: IFileOverwriteOptions): Promise<void> {
		const source = this.toFilePath(from),
			target = this.toFilePath(to);
		if (await fs.lstat(target).catch(() => undefined)) {
			// Zajęte miejsce rozstrzyga oryginał: odmawia, zastępuje albo zmienia tylko wielkość liter w nazwie.
			await super.rename(from, to, options);
			return;
		}
		try {
			await fs.rename(source, target);
		} catch (error) {
			if (error.code !== 'EXDEV') {
				throw error;
			}
			// Źródło znika dopiero po powstaniu kopii, więc przerwanie niczego nie gubi.
			await copyWhole(source, target, { preserveTimestamps: true });
			await deleteInPlace(source);
		}
	}

	private async writeWithCopy(resource: URI, content: Uint8Array, options: IFileWriteOptions): Promise<void> {
		const file = this.toFilePath(resource);
		const before = await stat(file);
		// Nowy plik nie ma treści do stracenia.
		if (!before) {
			await super.writeFile(resource, content, options);
			if (path.dirname(file) === this.privateDirectory) {
				await fs.chmod(file, 0o600);
			}
			return;
		}
		const discardCopy = await this.keepCopy(file, content);
		try {
			await super.writeFile(resource, content, options);
		} catch (error) {
			const after = await stat(file);
			const untouched = after?.size === before.size && after.mtimeMs === before.mtimeMs;
			if (untouched) {
				await discardCopy();
			}
			throw error;
		}
		await discardCopy();
	}

	private async keepCopy(file: string, content: Uint8Array): Promise<() => Promise<void>> {
		try {
			return await this.recovery.add(file, content);
		} catch (error) {
			// Przy pełnym dysku zapis w miejscu najpierw wyczyściłby plik, a potem się nie udał.
			if (OUT_OF_SPACE.has(error.code)) {
				throw new Error('No space left to save the file safely', { cause: error });
			}
			this.logService.warn(`Zapis bez kopii zapasowej, bo nie udało się jej utworzyć: ${error.code ?? 'nieznany błąd'}`);
			return async () => undefined;
		}
	}
}

async function deleteInPlace(filePath: string): Promise<void> {
	await fs.rm(deletablePath(filePath), { recursive: true, maxRetries: DELETE_RETRIES });
}

/** Pod docelową nazwą pojawia się dopiero pełna kopia. Dowiązania kopiuje jako dowiązania, a zajętego miejsca nie zastępuje. */
async function copyWhole(source: string, target: string, { preserveTimestamps }: { readonly preserveTimestamps: boolean }): Promise<void> {
	await requireFree(target);
	// Tylko dla użytkownika, bo katalogi w kopii dostają uprawnienia źródła dopiero po skopiowaniu zawartości.
	const temporary = await fs.mkdtemp(path.join(path.dirname(target), '.term-code-'));
	try {
		const copy = path.join(temporary, path.basename(target));
		await fs.cp(source, copy, { recursive: true, verbatimSymlinks: true, preserveTimestamps });
		await dropSetId(temporary);
		// Kopiowanie mogło trwać długo i ktoś mógł w tym czasie zająć miejsce.
		await requireFree(target);
		await fs.rename(copy, target);
	} finally {
		await fs.rm(temporary, { recursive: true, force: true });
	}
}

async function requireFree(target: string): Promise<void> {
	if (await fs.lstat(target).catch(() => undefined)) {
		throw new Error('A file or folder already exists at the destination');
	}
}

/** Kopia cudzego pliku należy do użytkownika, więc z tymi bitami inni uruchamialiby ją z jego uprawnieniami. */
async function dropSetId(folder: string): Promise<void> {
	for (const entry of await fs.readdir(folder, { recursive: true, withFileTypes: true })) {
		const file = path.join(entry.parentPath, entry.name),
			{ mode } = entry.isFile() ? await fs.lstat(file) : { mode: 0 };
		if (mode & SET_ID_BITS) {
			await fs.chmod(file, mode & PERMISSION_BITS);
		}
	}
}

async function stat(file: string): Promise<{ size: number; mtimeMs: number } | undefined> {
	return fs.stat(file).catch(() => undefined);
}

/** Kanał plików zgodny z klientem VS Code. */
export class FileSystemChannel extends AbstractDiskFileSystemProviderChannel<RemoteAgentConnectionContext> {
	private readonly transformers = new Map<string, IURITransformer>();

	constructor(
		provider: RecoverableFileSystemProvider,
		log: ILogService,
		private readonly environment: IEnvironmentService,
	) {
		super(provider, log);
		this._register(provider);
	}

	protected override getUriTransformer({ remoteAuthority }: RemoteAgentConnectionContext): IURITransformer {
		let transformer = this.transformers.get(remoteAuthority);
		if (!transformer) {
			this.transformers.set(remoteAuthority, (transformer = createURITransformer(remoteAuthority)));
		}
		return transformer;
	}

	protected override transformIncoming(transformer: IURITransformer, resource: UriComponents): URI {
		return URI.revive(transformer.transformIncoming(resource));
	}

	protected override createSessionFileWatcher(transformer: IURITransformer, emitter: Emitter<IFileChange[] | string>): ISessionFileWatcher {
		return new SessionFileWatcher(transformer, emitter, this.logService, this.environment);
	}
}

class SessionFileWatcher extends AbstractSessionFileWatcher {
	protected override getRecursiveWatcherOptions(): undefined {
		return undefined;
	}
	protected override getExtraExcludes(): undefined {
		return undefined;
	}
}
