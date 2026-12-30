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

/** How many times we try to delete a folder in which files are being created at the same time. The same as VS Code. */
const DELETE_RETRIES = 3;
/** `setuid` and `setgid`: the program runs with the permissions of the file's owner or group. */
const SET_ID_BITS = 0o6000,
	PERMISSION_BITS = 0o777;
const OUT_OF_SPACE = new Set(['ENOSPC', 'EDQUOT']);

/**
 * Disk access from VS Code, extended with a copy for the time of saving, safe copying, and moving and deleting without a trace in the
 * shared `/tmp`.
 */
export class RecoverableFileSystemProvider extends DiskFileSystemProvider {
	private readonly pending = new Set<Promise<void>>();

	constructor(
		log: ILogService,
		private readonly recovery: RecoveryStore,
		/** Only the user can read new files in this folder. */
		private readonly privateDirectory: string,
	) {
		super(log);
	}

	override writeFile(resource: URI, content: Uint8Array, options: IFileWriteOptions): Promise<void> {
		return this.track(this.writeWithCopy(resource, content, options));
	}

	/**
	 * The original moves a folder to the shared `/tmp` and deletes it in the background. Its content would be visible to others there, and
	 * after the program ends it would stay on the disk. A link disappears alone, without the folder it points to.
	 */
	override delete(resource: URI, options: IFileDeleteOptions): Promise<void> {
		return options.recursive ? this.track(deleteInPlace(this.toFilePath(resource))) : super.delete(resource, options);
	}

	override rename(from: URI, to: URI, options: IFileOverwriteOptions): Promise<void> {
		return this.track(this.move(from, to, options));
	}

	/** The original hangs the server on a named pipe, and when interrupted leaves an incomplete copy that looks finished. */
	override copy(from: URI, to: URI): Promise<void> {
		return this.track(copyWhole(this.toFilePath(from), this.toFilePath(to), { preserveTimestamps: false }));
	}

	async whenIdle(): Promise<void> {
		while (this.pending.size) {
			await Promise.all(this.pending);
		}
	}

	/** The server will not finish its work before this operation. */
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
	 * When moving to another disk, the original copies what links point to, loses broken ones, and moves the source to the shared `/tmp`.
	 */
	private async move(from: URI, to: URI, options: IFileOverwriteOptions): Promise<void> {
		const source = this.toFilePath(from),
			target = this.toFilePath(to);
		if (await fs.lstat(target).catch(() => undefined)) {
			// The original settles a taken place: it refuses, replaces or changes only the letter case in the name.
			await super.rename(from, to, options);
			return;
		}
		try {
			await fs.rename(source, target);
		} catch (error) {
			if (error.code !== 'EXDEV') {
				throw error;
			}
			// The source disappears only after the copy is made, so an interruption loses nothing.
			await copyWhole(source, target, { preserveTimestamps: true });
			await deleteInPlace(source);
		}
	}

	private async writeWithCopy(resource: URI, content: Uint8Array, options: IFileWriteOptions): Promise<void> {
		const file = this.toFilePath(resource);
		const before = await stat(file);
		// A new file has no content to lose.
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
			// On a full disk, saving in place would first clear the file and then fail.
			if (OUT_OF_SPACE.has(error.code)) {
				throw new Error('No space left to save the file safely', { cause: error });
			}
			this.logService.warn(`Saving without a backup copy, because it could not be created: ${error.code ?? 'unknown error'}`);
			return async () => undefined;
		}
	}
}

async function deleteInPlace(filePath: string): Promise<void> {
	await fs.rm(deletablePath(filePath), { recursive: true, maxRetries: DELETE_RETRIES });
}

/** Only a complete copy appears under the target name. Copies links as links and does not replace a taken place. */
async function copyWhole(source: string, target: string, { preserveTimestamps }: { readonly preserveTimestamps: boolean }): Promise<void> {
	await requireFree(target);
	// Only for the user, because folders in the copy get the source's permissions only after their contents are copied.
	const temporary = await fs.mkdtemp(path.join(path.dirname(target), '.term-code-'));
	try {
		const copy = path.join(temporary, path.basename(target));
		await fs.cp(source, copy, { recursive: true, verbatimSymlinks: true, preserveTimestamps });
		await dropSetId(temporary);
		// Copying may have taken long, and someone may have taken the place in the meantime.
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

/** A copy of someone else's file belongs to the user, so with these bits others would run it with the user's permissions. */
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

/** A file channel compatible with the VS Code client. */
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
