import {
	KeybindingsEditingService,
	type IKeybindingService,
	type ITextFileService,
	type ITextModelService,
	type IUserDataProfileService,
} from '../../upstream/keybindings.js';
import type { URI } from '../../upstream/editor.js';
import { VSBuffer, type IFileService } from '../../upstream/remote.js';
import type { TextDocument } from '../editor/document.js';

export interface KeybindingsDocumentHost {
	readonly files: IFileService;
	/** `keybindings.json` open on a tab. */
	readonly openedDocument: () => TextDocument | undefined;
	/** Loads the file without showing it on a tab. */
	readonly loadDocument: () => Promise<TextDocument>;
}

/**
 * Changes `keybindings.json` with VS Code code that keeps the file's comments and layout. Here are only the services it uses:
 * `TextDocument` provides the content, saving and detecting outside changes. A change in a file open on a tab is visible there.
 */
export function createKeybindingsEditing(
	resource: URI,
	keybindings: IKeybindingService,
	{ files, openedDocument, loadDocument }: KeybindingsDocumentHost,
): KeybindingsEditingService {
	// The service makes changes one after another, so it saves one document at a time.
	let current: TextDocument | undefined;
	const models = {
		createModelReference: async () => {
			const opened = openedDocument();
			await opened?.refresh();
			const document = (current = opened ?? (await loadDocument()));
			return {
				object: { textEditorModel: document.editor.model },
				dispose: () => {
					if (document !== opened) {
						document.dispose();
					}
				},
			};
		},
	} as unknown as ITextModelService;
	const textFiles = {
		isDirty: () => openedDocument()?.isDirty ?? false,
		write: (uri: URI, content: string) => files.writeFile(uri, VSBuffer.fromString(content)),
		save: () => current!.save(),
	} as unknown as ITextFileService;
	const profiles = { currentProfile: { keybindingsResource: resource } } as unknown as IUserDataProfileService;
	return new KeybindingsEditingService(models, textFiles, files, profiles, keybindings);
}
