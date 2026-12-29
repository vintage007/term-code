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
	/** `keybindings.json` otwarty na karcie. */
	readonly openedDocument: () => TextDocument | undefined;
	/** Wczytuje plik bez pokazywania go na karcie. */
	readonly loadDocument: () => Promise<TextDocument>;
}

/**
 * Zmienia `keybindings.json` kodem VS Code, który zachowuje komentarze i układ pliku. Tu są tylko usługi, których używa:
 * treść, zapis i wykrywanie zmian z zewnątrz daje `TextDocument`. Zmiana w pliku otwartym na karcie jest na niej widoczna.
 */
export function createKeybindingsEditing(
	resource: URI,
	keybindings: IKeybindingService,
	{ files, openedDocument, loadDocument }: KeybindingsDocumentHost,
): KeybindingsEditingService {
	// Usługa wykonuje zmiany po kolei, więc naraz zapisuje jeden dokument.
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
