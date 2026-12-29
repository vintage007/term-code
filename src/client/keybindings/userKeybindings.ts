import { Disposable, Emitter, URI } from '../../upstream/editor.js';
import { FileOperation, RunOnceScheduler, type IUserKeybindingItem } from '../../upstream/keybindings.js';
import { VSBuffer, type IFileService } from '../../upstream/remote.js';
import { readTextFile } from '../editor/document.js';
import { EMPTY_KEYBINDINGS_FILE, parseKeybindings } from './keybindingsFile.js';

/** Zmiana pliku z zewnątrz przychodzi w kilku zdarzeniach. Tyle samo czeka VS Code. */
const RELOAD_DELAY_MS = 50;

/** Skróty użytkownika z `keybindings.json`. Każda zmiana pliku działa od razu, bez ponownego uruchamiania. */
export class UserKeybindings extends Disposable {
	private readonly didChange = this._register(new Emitter<readonly IUserKeybindingItem[]>());
	readonly onDidChange = this.didChange.event;
	private text = '';
	private loading: Promise<void> = Promise.resolve();

	constructor(
		readonly resource: URI,
		private readonly files: IFileService,
		private readonly reportError: (message: string) => void,
	) {
		super();
		const reload = this._register(new RunOnceScheduler(() => void this.load(), RELOAD_DELAY_MS));
		this._register(
			files.onDidFilesChange(event => {
				if (event.contains(resource)) {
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
		const watch = { recursive: false, excludes: [] };
		this._register(files.watch(URI.joinPath(resource, '..'), watch));
		// Plik może być dowiązaniem, a wtedy zmian nie widać w jego katalogu.
		this._register(files.watch(resource, watch));
	}

	/** Odczyty idą po kolei, żeby starsza treść nie zastąpiła nowszej. Błąd odczytu zostawia dotychczasowe skróty. */
	load(): Promise<void> {
		this.loading = this.loading
			.then(() => this.read())
			.catch(error => this.reportError(`Unable to read keybindings.json: ${error.message}`));
		return this.loading;
	}

	/** Tworzy plik, jeśli go nie ma. */
	async ensureFile(): Promise<void> {
		if (!(await this.files.exists(this.resource))) {
			await this.files.writeFile(this.resource, VSBuffer.fromString(EMPTY_KEYBINDINGS_FILE));
		}
	}

	private async read(): Promise<void> {
		const { text } = await readTextFile(this.resource, this.files);
		if (text === this.text) {
			return;
		}
		this.text = text;
		const { items, problems } = parseKeybindings(text);
		this.didChange.fire(items);
		if (problems[0]) {
			const others = problems.length > 1 ? ` (and ${problems.length - 1} more)` : '';
			this.reportError(`Problem in keybindings.json: ${problems[0]}${others}`);
		}
	}
}
