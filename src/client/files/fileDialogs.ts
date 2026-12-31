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
	/** The home folder on the server; `~` at the start of a path stands for it. */
	userHome(): Promise<URI>;
	notify(message: string): void;
}

/**
 * The "Open File or Folder", "Open Folder" and "Save As" windows. This is the VS Code window for remote work: a path in a field, with the
 * folder contents below it. It asks the server, so it shows files from the server's computer. Here are only the services it uses.
 */
export class FileDialogs {
	/** Remembers the choice about hidden files. */
	private readonly storage = new InMemoryStorageService();

	constructor(
		private readonly services: EditorServices,
		private readonly host: FileDialogsHost,
	) {}

	/** Starts with the contents of `parent`, to choose one of its items. */
	async openFileOrFolder(parent: URI): Promise<URI | undefined> {
		return this.open({ title: 'Open File or Folder', canSelectFiles: true, canSelectFolders: true, defaultUri: parent });
	}

	/** Shows only folders, and can create a missing one. */
	async openFolder(parent: URI): Promise<URI | undefined> {
		return this.open({ title: 'Open Folder', canSelectFiles: false, canSelectFolders: true, defaultUri: parent });
	}

	/** Also asks about overwriting an existing file and creating a missing folder. */
	saveAs(suggested: URI): Promise<URI | undefined> {
		return this.create().showSaveDialog({ title: 'Save As', defaultUri: suggested, availableFileSystems: [Schemas.vscodeRemote] });
	}

	private async open(options: Parameters<SimpleFileDialog['showOpenDialog']>[0]): Promise<URI | undefined> {
		const picked = await this.create().showOpenDialog({ ...options, openLabel: 'Open', availableFileSystems: [Schemas.vscodeRemote] });
		return picked?.[0];
	}

	/** The window works once and disposes of itself when it goes away. */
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
			// Without a description of the server the window assumes the same system there as on the client. Both are always Unix.
			{ getEnvironment: async () => null } as unknown as IRemoteAgentService,
			{ defaultUriScheme: Schemas.vscodeRemote, userHome } as unknown as IPathService,
			{} as IKeybindingService,
			services.contextKeys,
			{ isScreenReaderOptimized: () => false } as unknown as IAccessibilityService,
			this.storage,
			services.settings as unknown as IConfigurationService,
		);
	}
}
