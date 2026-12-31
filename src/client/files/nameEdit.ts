import { Disposable } from '../../upstream/editor.js';
import type { EditorServices } from '../editor/services.js';
import { TextInput } from '../editor/textInput.js';
import type { ExplorerItem } from '../workbench/explorer.js';
import { validateFileName, type NameProblem } from './fileNames.js';

/** Typing a name in the file tree: a new one or a changed one. */
export class NameEdit extends Disposable {
	readonly input: TextInput;
	private isSubmitted = false;

	constructor(
		services: EditorServices,
		/** The item being changed, or a placeholder for one that is not on disk yet. */
		readonly item: ExplorerItem,
		readonly isNew: boolean,
		private readonly isTaken: (name: string) => boolean,
		/** Makes the change after the name is confirmed. */
		readonly apply: (name: string) => Promise<void>,
	) {
		super();
		this.input = this._register(new TextInput(services, ''));
		// The field has one line, and a name from disk may even contain a new line.
		const name = item.name.replace(/[\r\n]/g, ''),
			extension = item.isDirectory ? -1 : name.lastIndexOf('.');
		this.input.value = name;
		this.input.select(0, extension > 0 ? extension : name.length);
	}

	/** An empty field reports an error only after an attempt to confirm. */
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
