export { compareFileNamesDefault as compareFileNames } from 'vs/base/common/comparers.js';
export { VSBuffer } from 'vs/base/common/buffer.js';
export type { CancellationToken } from 'vs/base/common/cancellation.js';
export type { Event } from 'vs/base/common/event.js';
export { Schemas } from 'vs/base/common/network.js';
export { URI } from 'vs/base/common/uri.js';
export type { IChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { ISocket } from 'vs/base/parts/ipc/common/ipc.net.js';
export { NodeSocket } from 'vs/base/parts/ipc/node/ipc.net.js';
export { DiskFileSystemProviderClient } from 'vs/platform/files/common/diskFileSystemProviderClient.js';
export {
	FileOperationError,
	FileChangeType,
	FileOperationResult,
	type FileChangesEvent,
	type IFileService,
	type IFileStat,
	type IFileStatWithMetadata,
	FileSystemProviderCapabilities,
} from 'vs/platform/files/common/files.js';
export { FileService } from 'vs/platform/files/common/fileService.js';
export { NullLogService, type ILogService } from 'vs/platform/log/common/log.js';
export { product } from './product.js';
export { makeRawSocketHeaders } from 'vs/platform/remote/common/managedSocket.js';
export { connectRemoteAgentManagement, type ManagementPersistentConnection } from 'vs/platform/remote/common/remoteAgentConnection.js';
export { RemoteConnectionType, WebSocketRemoteConnection } from 'vs/platform/remote/common/remoteAuthorityResolver.js';
export { RemoteSocketFactoryService, type ISocketFactory } from 'vs/platform/remote/common/remoteSocketFactoryService.js';
export { SignService } from 'vs/platform/sign/node/signService.js';
export { REMOTE_FILE_SYSTEM_CHANNEL_NAME } from 'vs/workbench/services/remote/common/remoteFileSystemProviderClient.js';
