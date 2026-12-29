import { URI } from '../../upstream/editor.js';
import { FileOperationError, FileOperationResult, type IFileService } from '../../upstream/remote.js';
import type { TextDocument } from '../editor/document.js';

export interface FileMoverHost {
	readonly files: IFileService;
	/** Otwarte pliki: podany albo leżące w podanym katalogu. */
	documentsIn(resource: URI): readonly TextDocument[];
	/** Karty przeniesionych plików mają pokazywać nowe położenie, a usuniętych zniknąć. */
	didMove(source: URI, target: URI): Promise<void>;
	didDelete(resource: URI): void;
}

/** Przenosi pliki na dysku razem z ich kartami. Łączenie katalogów działa jak `getMergeFileEdits` z `fileImportExport.ts` w VS Code. */
export class FileMover {
	constructor(private readonly host: FileMoverHost) {}

	/** Zajęte miejsce zgłasza błędem, który rozpoznaje `isMoveConflict`, chyba że wolno je zastąpić. */
	async move(source: URI, target: URI, { overwrite }: { readonly overwrite: boolean }): Promise<void> {
		const { host } = this;
		// Trwający zapis utworzyłby plik pod starą nazwą.
		await Promise.all([source, target].flatMap(resource => host.documentsIn(resource)).map(document => document.whenSaved()));
		await host.files.move(source, target, overwrite);
		if (overwrite) {
			host.didDelete(target);
		}
		await host.didMove(source, target);
	}

	/** Łączy zawartość katalogów, a pliki o tych samych nazwach zastępuje. */
	async merge(source: URI, target: URI): Promise<void> {
		const { files } = this.host,
			{ children = [] } = await files.resolve(source);
		for (const { resource, name } of children) {
			const next = URI.joinPath(target, name);
			await ((await this.canMerge(resource, next)) ? this.merge(resource, next) : this.move(resource, next, { overwrite: true }));
		}
		// Bez `recursive`, żeby nie usunąć pliku, który ktoś dodał w międzyczasie.
		await files.del(source, { recursive: false });
	}

	/** Oba są katalogami. Dowiązanie przenosi się samo, bez zawartości katalogu, na który wskazuje. */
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
