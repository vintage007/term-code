export type { CancellationToken } from 'vs/base/common/cancellation.js';
export { isCancellationError } from 'vs/base/common/errors.js';
export { Emitter, Event } from 'vs/base/common/event.js';
export { toDisposable, type DisposableStore, type IDisposable } from 'vs/base/common/lifecycle.js';
export { URI, type UriComponents } from 'vs/base/common/uri.js';
export { createURITransformer } from 'vs/base/common/uriTransformer.js';
export type { IURITransformer } from 'vs/base/common/uriIpc.js';
export { IPCServer, type ClientConnectionEvent, type IServerChannel } from 'vs/base/parts/ipc/common/ipc.js';
export type { IMessagePassingProtocol } from 'vs/base/parts/ipc/common/ipc.js';
export { IConfigurationService } from 'vs/platform/configuration/common/configuration.js';
export { IEnvironmentService, INativeEnvironmentService } from 'vs/platform/environment/common/environment.js';
export type {
	IFileChange,
	IFileDeleteOptions,
	IFileOverwriteOptions,
	IFileWriteOptions,
	IWatchOptions,
} from 'vs/platform/files/common/files.js';
export { DiskFileSystemProvider } from 'vs/platform/files/node/diskFileSystemProvider.js';
export {
	AbstractDiskFileSystemProviderChannel,
	AbstractSessionFileWatcher,
	type ISessionFileWatcher,
} from 'vs/platform/files/node/diskFileSystemProviderServer.js';
export { IInstantiationService } from 'vs/platform/instantiation/common/instantiation.js';
export { InstantiationService } from 'vs/platform/instantiation/common/instantiationService.js';
export { ServiceCollection } from 'vs/platform/instantiation/common/serviceCollection.js';
export { ILogService } from 'vs/platform/log/common/log.js';
export { product } from './product.js';
export { IProductService } from 'vs/platform/product/common/productService.js';
export type { RemoteAgentConnectionContext } from 'vs/platform/remote/common/remoteAgentEnvironment.js';
export { ITelemetryService } from 'vs/platform/telemetry/common/telemetry.js';
export { NullTelemetryService } from 'vs/platform/telemetry/common/telemetryUtils.js';
export type { ServerConnectionToken } from 'vs/server/node/serverConnectionToken.js';
export { ServerEnvironmentService, type ServerParsedArgs } from 'vs/server/node/serverEnvironmentService.js';
export { IServerLifetimeService, ServerLifetimeService } from 'vs/server/node/serverLifetimeService.js';
export { REMOTE_FILE_SYSTEM_CHANNEL_NAME } from 'vs/workbench/services/remote/common/remoteFileSystemProviderClient.js';
