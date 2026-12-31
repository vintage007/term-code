import { URI } from '../../upstream/editor.js';
import { FileOperationError, FileOperationResult, type IFileService } from '../../upstream/remote.js';
import type { TextDocument } from '../editor/document.js';

export interface FileMoverHost {
	readonly files: IFileService;
	/** Open files: the given one or those in the given folder. */
	documentsIn(resource: URI): readonly TextDocument[];
	/** The tabs of moved files should show the new location, and those of deleted files should disappear. */
	didMove(source: URI, target: URI): Promise<void>;
	didDelete(resource: URI): void;
}

/** Moves files on disk together with their tabs. Merging folders works like `getMergeFileEdits` from `fileImportExport.ts` in VS Code. */
export class FileMover {
	constructor(private readonly host: FileMoverHost) {}

	/** Reports a taken place with an error that `isMoveConflict` recognizes, unless it may be replaced. */
	async move(source: URI, target: URI, { overwrite }: { readonly overwrite: boolean }): Promise<void> {
		const { host } = this;
		// A save in progress would create a file under the old name.
		await Promise.all([source, target].flatMap(resource => host.documentsIn(resource)).map(document => document.whenSaved()));
		await host.files.move(source, target, overwrite);
		if (overwrite) {
			host.didDelete(target);
		}
		await host.didMove(source, target);
	}

	/** Merges the contents of folders and replaces files with the same names. */
	async merge(source: URI, target: URI): Promise<void> {
		const { files } = this.host,
			{ children = [] } = await files.resolve(source);
		for (const { resource, name } of children) {
			const next = URI.joinPath(target, name);
			await ((await this.canMerge(resource, next)) ? this.merge(resource, next) : this.move(resource, next, { overwrite: true }));
		}
		// Without `recursive`, so as not to delete a file that someone added in the meantime.
		await files.del(source, { recursive: false });
	}

	/** Both are folders. A link moves by itself, without the contents of the folder it points to. */
	async canMerge(source: URI, target: URI): Promise<boolean> {
		const isFolder = async (resource: URI): Promise<boolean> => {
			const stat = await this.host.files.stat(resource).catch(() => undefined);
			return stat !== undefined && stat.isDirectory && !stat.isSymbolicLink;
		};
		return (await isFolder(source)) && (await isFolder(target));
	}
}

export const isMoveConflict = (error: unknown): boolean =>
	error instanceof FileOperationError && error.fileOperationResult === FileOperationResult.FILE_MOVE_CONFLICT;
