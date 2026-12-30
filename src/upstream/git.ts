/** Warstwa poleceń Gita z wbudowanego rozszerzenia VS Code. Moduł `vscode` zastępuje `overrides/vscodeApi.ts`. */
export { findGit, Git, GitError, type IFileStatus, type Repository, type SpawnOptions } from 'vscode-git/git.js';
export { GitErrorCodes } from 'vscode-git/api/git.constants.js';
export { VSBuffer } from 'vs/base/common/buffer.js';
export { CancellationToken } from 'vs/base/common/cancellation.js';
export type { Event } from 'vs/base/common/event.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { ILogService } from 'vs/platform/log/common/log.js';
