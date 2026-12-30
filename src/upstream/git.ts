/** Warstwa poleceń Gita z wbudowanego rozszerzenia VS Code. Moduł `vscode` zastępuje `overrides/vscodeApi.ts`. */
export { findGit, Git, GitError, type IFileStatus, type IGitOptions, type Repository, type SpawnOptions } from 'vscode-git/git.js';
export { GitErrorCodes, RefType } from 'vscode-git/api/git.constants.js';
export type { Branch } from 'vscode-git/api/git.js';
export { VSBuffer } from 'vs/base/common/buffer.js';
export { CancellationToken } from 'vs/base/common/cancellation.js';
export { CancellationError } from 'vs/base/common/errors.js';
export { Emitter, type Event } from 'vs/base/common/event.js';
export { Disposable, toDisposable } from 'vs/base/common/lifecycle.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { ILogService } from 'vs/platform/log/common/log.js';
