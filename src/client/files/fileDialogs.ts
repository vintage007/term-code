import { InMemoryStorageService, type IQuickInputService, type URI } from '../../upstream/editor.js';
import {
	SimpleFileDialog,
	type IAccessibilityService,
	type IConfigurationService,
	type IFileDialogService,
	type IKeybindingService,
	type ILabelService,
	type IModelService,
	type INotificationService,
	type IPathService,
	type IRemoteAgentService,
	type IWorkbenchEnvironmentService,
	type IWorkspaceContextService,
} from '../../upstream/fileDialog.js';
import { Schemas, type IFileService } from '../../upstream/remote.js';
import { REMOTE_AUTHORITY } from '../../shared/protocol.js';
import type { EditorServices } from '../editor/services.js';

export interface FileDialogsHost {
	readonly files: IFileService;
	readonly quickInput: IQuickInputService;
	/** Katalog domowy na serwerze; zastępuje go `~` na początku ścieżki. */
	userHome(): Promise<URI>;
	notify(message: string): void;
}

/**
 * Okna „Open File or Folder”, „Open Folder” i „Save As”. To okno VS Code do pracy zdalnej: ścieżka w polu, a pod nią zawartość
 * katalogu. Pyta serwer, więc pokazuje pliki z jego komputera. Tu są tylko usługi, których używa.
 */
export class FileDialogs {
	/** Pamięta wybór ukrytych plików. */
	private readonly storage = new InMemoryStorageService();

	constructor(
		private readonly services: EditorServices,
		private readonly host: FileDialogsHost,
	) {}

	/** Zaczyna od zawartości `parent`, żeby wybrać jedną z jego pozycji. */
	async openFileOrFolder(parent: URI): Promise<URI | undefined> {
		return this.open({ title: 'Open File or Folder', canSelectFiles: true, canSelectFolders: true, defaultUri: parent });
	}

	/** Pokazuje same katalogi, a brakujący może utworzyć. */
	async openFolder(parent: URI): Promise<URI | undefined> {
		return this.open({ title: 'Open Folder', canSelectFiles: false, canSelectFolders: true, defaultUri: parent });
	}

	/** Pyta też o nadpisanie istniejącego pliku i utworzenie brakującego katalogu. */
	saveAs(suggested: URI): Promise<URI | undefined> {
		return this.create().showSaveDialog({ title: 'Save As', defaultUri: suggested, availableFileSystems: [Schemas.vscodeRemote] });
	}

	private async open(options: Parameters<SimpleFileDialog['showOpenDialog']>[0]): Promise<URI | undefined> {
		const picked = await this.create().showOpenDialog({ ...options, openLabel: 'Open', availableFileSystems: [Schemas.vscodeRemote] });
		return picked?.[0];
	}

	/** Okno działa raz i zwalnia się samo, gdy znika. */
	private create(): SimpleFileDialog {
		const { host, services } = this,
			userHome = (): Promise<URI> => host.userHome();
		return new SimpleFileDialog(
			host.files,
			host.quickInput,
			{ getSeparator: () => '/' } as unknown as ILabelService,
			{ getWorkspace: () => ({ folders: [] }) } as unknown as IWorkspaceContextService,
			{ info: (message: string) => host.notify(message) } as unknown as INotificationService,
			{ preferredHome: userHome } as unknown as IFileDialogService,
			{ getModel: () => null } as unknown as IModelService,
			services.languages,
			{ remoteAuthority: REMOTE_AUTHORITY } as unknown as IWorkbenchEnvironmentService,
			// Bez opisu serwera okno przyjmuje, że działa tam ten sam system co u klienta. Oba to zawsze Unix.
			{ getEnvironment: async () => null } as unknown as IRemoteAgentService,
			{ defaultUriScheme: Schemas.vscodeRemote, userHome } as unknown as IPathService,
			{} as IKeybindingService,
			services.contextKeys,
			{ isScreenReaderOptimized: () => false } as unknown as IAccessibilityService,
			this.storage,
			{ getValue: () => undefined } as unknown as IConfigurationService,
		);
	}
}
