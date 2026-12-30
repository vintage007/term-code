/** The Git command layer from the built-in VS Code extension. `overrides/vscodeApi.ts` replaces the `vscode` module. */
export {
	findGit,
	Git,
	GitError,
	type Commit,
	type IFileStatus,
	type IGitOptions,
	type Repository,
	type SpawnOptions,
} from 'vscode-git/git.js';
export { ForcePushMode, GitErrorCodes, RefType, Status } from 'vscode-git/api/git.constants.js';
export type { Branch } from 'vscode-git/api/git.js';
export { VSBuffer } from 'vs/base/common/buffer.js';
export { CancellationToken } from 'vs/base/common/cancellation.js';
export { CancellationError } from 'vs/base/common/errors.js';
export { Emitter, type Event } from 'vs/base/common/event.js';
export { Disposable, toDisposable } from 'vs/base/common/lifecycle.js';
export { URI } from 'vs/base/common/uri.js';
export type { IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { ILogService } from 'vs/platform/log/common/log.js';
