import type { EditorServices } from '../editor/services.js';
import type { ICodeEditor } from '../../upstream/editor.js';
import { NullTelemetryService } from '../../upstream/editor.js';
import {
	AbstractEditorCommandsQuickAccessProvider,
	getEnabledMenuItems,
	MenuId,
	type ICommandQuickPick,
	type ICommandService,
	type IDialogService,
	type IKeybindingService,
} from '../../upstream/quickInput.js';

/** The command palette. Filtering, order and history are from VS Code; here is only the list of commands. */
export class CommandPalette extends AbstractEditorCommandsQuickAccessProvider {
	constructor(
		private readonly services: EditorServices,
		keybindings: IKeybindingService,
		commands: ICommandService,
		dialogs: IDialogService,
	) {
		super(
			{ showAlias: false, noResultsPick: { label: 'No matching commands', commandId: '' } },
			services.instantiation,
			keybindings,
			commands,
			NullTelemetryService,
			dialogs,
		);
	}

	protected override get activeTextEditorControl(): ICodeEditor | undefined {
		return this.services.host.activeEditor()?.asCodeEditor;
	}

	protected override async getCommandPicks(): Promise<ICommandQuickPick[]> {
		const windowCommands = getEnabledMenuItems(MenuId.CommandPalette, this.services.contextKeys).map(({ command: { id, title } }) => ({
			commandId: id,
			label: typeof title === 'string' ? title : title.value,
		}));
		return [...this.getCodeEditorCommandPicks(), ...windowCommands];
	}

	protected override hasAdditionalCommandPicks(): boolean {
		return false;
	}
	protected override async getAdditionalCommandPicks(): Promise<ICommandQuickPick[]> {
		return [];
	}
}
