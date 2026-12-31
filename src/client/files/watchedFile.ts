import { Disposable, Emitter, MutableDisposable, URI } from '../../upstream/editor.js';
import { FileOperation, RunOnceScheduler } from '../../upstream/keybindings.js';
import { FileChangeType, VSBuffer, type IFileService, type IFileStat } from '../../upstream/remote.js';
import { MAX_SETTINGS_FILE_BYTES } from '../../shared/limits.js';
import { readTextFile } from '../editor/document.js';

/** A change made to the file from outside arrives in several events. VS Code waits the same amount of time. */
const RELOAD_DELAY_MS = 50;
const WATCH_OPTIONS = { recursive: false, excludes: [] };

/** A settings file in which every change takes effect right away, without a restart. A missing one is like an empty one. */
export class WatchedFile extends Disposable {
	private readonly didChange = this._register(new Emitter<string>());
	/** Passes on the new content. */
	readonly onDidChange = this.didChange.event;
	private readonly folder = URI.joinPath(this.resource, '..');
	private readonly folderWatch = this._register(new MutableDisposable());
	private readonly fileWatch = this._register(new MutableDisposable());
	private text = '';
	private loading: Promise<void> = Promise.resolve();

	constructor(
		private readonly resource: URI,
		/** The name used in messages. */
		private readonly name: string,
		private readonly files: IFileService,
		private readonly reportError: (message: string) => void,
	) {
		super();
		const reload = this._register(new RunOnceScheduler(() => void this.load(), RELOAD_DELAY_MS));
		this._register(
			files.onDidFilesChange(event => {
				const isFolderNew = event.contains(this.folder, FileChangeType.ADDED);
				if (isFolderNew) {
					// The watching so far concerned a folder that did not exist.
					this.folderWatch.clear();
				}
				if (isFolderNew || event.contains(resource)) {
					reload.schedule();
				}
			}),
		);
		this._register(
			files.onDidRunOperation(event => {
				if (event.isOperation(FileOperation.WRITE) && event.resource.toString() === resource.toString()) {
					void this.load();
				}
			}),
		);
	}

	/** Reads go one after another, so that older content does not replace newer. A read error keeps the existing content. */
	load(): Promise<void> {
		this.loading = this.loading
			.then(() => this.read())
			.catch(error => {
				// Nobody uses the closed folder any more.
				if (!this._store.isDisposed) {
					this.reportError(`Unable to read ${this.name}: ${error.message}`);
				}
			});
		return this.loading;
	}

	/** Creates the file if it does not exist. */
	async ensureExists(content: string): Promise<void> {
		if (!(await this.files.exists(this.resource))) {
			await this.files.writeFile(this.resource, VSBuffer.fromString(content));
		}
	}

	/**
	 * Watches the folder and the file itself, because changes in a file that a link leads to are not visible in the link's folder. First it
	 * checks what they are: a pipe would stop the whole server when read or watched, and the project may have been prepared by a stranger.
	 */
	private async follow(): Promise<void> {
		const kindOf = (uri: URI): Promise<Pick<IFileStat, 'isFile' | 'isDirectory'> | undefined> =>
			this.files.stat(uri).catch(() => undefined);
		const [parent, file] = await Promise.all([kindOf(this.folder), kindOf(this.resource)]);
		if ((parent && !parent.isDirectory) || (file && !file.isFile)) {
			throw new Error('it is not a file');
		}
		if (this._store.isDisposed) {
			return;
		}
		this.folderWatch.value ??= this.files.watch(this.folder, WATCH_OPTIONS);
		if (file) {
			this.fileWatch.value ??= this.files.watch(this.resource, WATCH_OPTIONS);
		}
	}

	private async read(): Promise<void> {
		await this.follow();
		const { text } = await readTextFile(this.resource, this.files, MAX_SETTINGS_FILE_BYTES);
		if (text !== this.text && !this._store.isDisposed) {
			this.text = text;
			this.didChange.fire(text);
		}
	}
}

/** A description of the first error in the file and the number of the others. */
export function describeProblems(name: string, problems: readonly string[]): string | undefined {
	const others = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
	return problems[0] === undefined ? undefined : `Problem in ${name}: ${problems[0]}${others}`;
}
