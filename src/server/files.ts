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
	type IFileWriteOptions,
	type ILogService,
	type ISessionFileWatcher,
	type IURITransformer,
	type RemoteAgentConnectionContext,
	type UriComponents,
} from '../upstream/server.js';
import type { RecoveryStore } from './recovery.js';

const OUT_OF_SPACE = new Set(['ENOSPC', 'EDQUOT']);

/** Dostęp do dysku z VS Code, uzupełniony o kopię na czas zapisu. */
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
		const write = this.writeWithCopy(resource, content, options);
		const settled = write.then(
			() => undefined,
			() => undefined,
		);
		this.pending.add(settled);
		void settled.then(() => this.pending.delete(settled));
		return write;
	}

	async whenIdle(): Promise<void> {
		while (this.pending.size) {
			await Promise.all(this.pending);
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
