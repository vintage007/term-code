/** Okno wyboru pliku i katalogu, którego VS Code używa przy pracy zdalnej. Działa bez przeglądarki. */
export { setInsertTextHandler } from './overrides/window.js';
export type { IModelService } from 'vs/editor/common/services/model.js';
export type { IAccessibilityService } from 'vs/platform/accessibility/common/accessibility.js';
export type { IConfigurationService } from 'vs/platform/configuration/common/configuration.js';
export type { IFileDialogService } from 'vs/platform/dialogs/common/dialogs.js';
export type { IKeybindingService } from 'vs/platform/keybinding/common/keybinding.js';
export type { ILabelService } from 'vs/platform/label/common/label.js';
export type { INotificationService } from 'vs/platform/notification/common/notification.js';
export type { IWorkspaceContextService } from 'vs/platform/workspace/common/workspace.js';
export { SimpleFileDialog } from 'vs/workbench/services/dialogs/browser/simpleFileDialog.js';
export type { IWorkbenchEnvironmentService } from 'vs/workbench/services/environment/common/environmentService.js';
export type { IPathService } from 'vs/workbench/services/path/common/pathService.js';
export type { IRemoteAgentService } from 'vs/workbench/services/remote/common/remoteAgentService.js';
