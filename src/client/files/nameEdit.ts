import { Disposable } from '../../upstream/editor.js';
import type { EditorServices } from '../editor/services.js';
import { TextInput } from '../editor/textInput.js';
import type { ExplorerItem } from '../workbench/explorer.js';
import { validateFileName, type NameProblem } from './fileNames.js';

/** Wpisywanie nazwy w drzewie plików: nowej albo zmienianej. */
export class NameEdit extends Disposable {
	readonly input: TextInput;
	private isSubmitted = false;

	constructor(
		services: EditorServices,
		/** Zmieniana pozycja albo zastępcza, której nie ma jeszcze na dysku. */
		readonly item: ExplorerItem,
		readonly isNew: boolean,
		private readonly isTaken: (name: string) => boolean,
		/** Wykonuje zmianę po zatwierdzeniu nazwy. */
		readonly apply: (name: string) => Promise<void>,
	) {
		super();
		this.input = this._register(new TextInput(services, ''));
		// Pole ma jeden wiersz, a nazwa z dysku może zawierać nawet nowy wiersz.
		const name = item.name.replace(/[\r\n]/g, ''),
			extension = item.isDirectory ? -1 : name.lastIndexOf('.');
		this.input.value = name;
		this.input.select(0, extension > 0 ? extension : name.length);
	}

	/** Puste pole zgłasza błąd dopiero po próbie zatwierdzenia. */
	get visibleProblem(): NameProblem | undefined {
		return this.input.value || this.isSubmitted ? this.problem : undefined;
	}
	showProblem(): void {
		this.isSubmitted = true;
	}
	get problem(): NameProblem | undefined {
		return validateFileName(this.input.value, name => name !== this.item.name && this.isTaken(name));
	}
}
