import { Disposable, Emitter, MutableDisposable, URI } from '../../upstream/editor.js';
import { FileOperation, RunOnceScheduler } from '../../upstream/keybindings.js';
import { FileChangeType, VSBuffer, type IFileService, type IFileStat } from '../../upstream/remote.js';
import { MAX_SETTINGS_FILE_BYTES } from '../../shared/limits.js';
import { readTextFile } from '../editor/document.js';

/** Zmiana pliku z zewnątrz przychodzi w kilku zdarzeniach. Tyle samo czeka VS Code. */
const RELOAD_DELAY_MS = 50;
const WATCH_OPTIONS = { recursive: false, excludes: [] };

/** Plik z ustawieniami, którego każda zmiana działa od razu, bez ponownego uruchamiania. Brakujący jest jak pusty. */
export class WatchedFile extends Disposable {
	private readonly didChange = this._register(new Emitter<string>());
	/** Przekazuje nową treść. */
	readonly onDidChange = this.didChange.event;
	private readonly folder = URI.joinPath(this.resource, '..');
	private readonly folderWatch = this._register(new MutableDisposable());
	private readonly fileWatch = this._register(new MutableDisposable());
	private text = '';
	private loading: Promise<void> = Promise.resolve();

	constructor(
		private readonly resource: URI,
		/** Nazwa w komunikatach. */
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
					// Dotychczasowe śledzenie dotyczyło katalogu, którego nie było.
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

	/** Odczyty idą po kolei, żeby starsza treść nie zastąpiła nowszej. Błąd odczytu zostawia dotychczasową. */
	load(): Promise<void> {
		this.loading = this.loading
			.then(() => this.read())
			.catch(error => {
				// Zamkniętego katalogu nikt już nie używa.
				if (!this._store.isDisposed) {
					this.reportError(`Unable to read ${this.name}: ${error.message}`);
				}
			});
		return this.loading;
	}

	/** Tworzy plik, jeśli go nie ma. */
	async ensureExists(content: string): Promise<void> {
		if (!(await this.files.exists(this.resource))) {
			await this.files.writeFile(this.resource, VSBuffer.fromString(content));
		}
	}

	/**
	 * Śledzi katalog i sam plik, bo zmian w pliku, do którego prowadzi dowiązanie, nie widać w jego katalogu. Najpierw sprawdza,
	 * czym są: potok zatrzymałby cały serwer przy odczycie i przy śledzeniu, a projekt mógł przygotować ktoś obcy.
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

/** Opis pierwszego błędu w pliku i liczba pozostałych. */
export function describeProblems(name: string, problems: readonly string[]): string | undefined {
	const others = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
	return problems[0] === undefined ? undefined : `Problem in ${name}: ${problems[0]}${others}`;
}
