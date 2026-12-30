import { Disposable, Emitter, type URI } from '../../upstream/editor.js';
import type { IUserKeybindingItem } from '../../upstream/keybindings.js';
import type { IFileService } from '../../upstream/remote.js';
import { describeProblems, WatchedFile } from '../files/watchedFile.js';
import { EMPTY_KEYBINDINGS_FILE, parseKeybindings } from './keybindingsFile.js';

const FILE_NAME = 'keybindings.json';

/** Skróty użytkownika z `keybindings.json`. */
export class UserKeybindings extends Disposable {
	private readonly didChange = this._register(new Emitter<readonly IUserKeybindingItem[]>());
	readonly onDidChange = this.didChange.event;
	private readonly file: WatchedFile;

	constructor(
		readonly resource: URI,
		files: IFileService,
		reportError: (message: string) => void,
	) {
		super();
		this.file = this._register(new WatchedFile(resource, FILE_NAME, files, reportError));
		this._register(
			this.file.onDidChange(text => {
				const { items, problems } = parseKeybindings(text),
					problem = describeProblems(FILE_NAME, problems);
				this.didChange.fire(items);
				if (problem !== undefined) {
					reportError(problem);
				}
			}),
		);
	}

	load(): Promise<void> {
		return this.file.load();
	}

	/** Tworzy plik, jeśli go nie ma. */
	ensureFile(): Promise<void> {
		return this.file.ensureExists(EMPTY_KEYBINDINGS_FILE);
	}
}
