/**
 * Replaces `vs/server/node/serverServices.ts`. The original always enables telemetry, AI agents, MCP and extension management. Here are
 * only the services that term-code uses; further channels come together with features.
 */
import * as os from 'node:os';
import * as path from 'node:path';
import { trustedFoldersFile, userDirectory } from '../shared/userData.js';
import {
	ENVIRONMENT_CHANNEL,
	GIT_CHANNEL,
	RECOVERY_CHANNEL,
	SEARCH_CHANNEL,
	TERMINAL_CHANNEL,
	type RecoveredFile,
} from '../shared/protocol.js';
import {
	Emitter,
	Event,
	IConfigurationService,
	IEnvironmentService,
	ILogService,
	INativeEnvironmentService,
	InstantiationService,
	IPCServer,
	IProductService,
	IServerLifetimeService,
	ITelemetryService,
	LogService,
	NullTelemetryService,
	product,
	REMOTE_FILE_SYSTEM_CHANNEL_NAME,
	ServerEnvironmentService,
	ServerLifetimeService,
	ServiceCollection,
	type ClientConnectionEvent,
	type DisposableStore,
	type IInstantiationService,
	type IMessagePassingProtocol,
	type IServerChannel,
	type RemoteAgentConnectionContext,
	type ServerConnectionToken,
	type ServerParsedArgs,
} from '../upstream/server.js';
import { Askpass } from './askpass.js';
import { FileSystemChannel, RecoverableFileSystemProvider } from './files.js';
import { GitChannel } from './gitChannel.js';
import { FileLogger } from './log.js';
import { RecoveryStore } from './recovery.js';
import { SearchChannel } from './searchChannel.js';
import { TerminalChannel } from './terminal.js';
import { TrustStore } from './trust.js';

export class SocketServer<TContext = string> extends IPCServer<TContext> {
	private readonly didConnect: Emitter<ClientConnectionEvent>;

	constructor() {
		const emitter = new Emitter<ClientConnectionEvent>();
		super(emitter.event);
		this.didConnect = emitter;
	}

	acceptConnection(protocol: IMessagePassingProtocol, onDidClientDisconnect: Event<void>): void {
		this.didConnect.fire({ protocol, onDidClientDisconnect });
	}
}

let files: RecoverableFileSystemProvider | undefined;

/** Finishes when no save is in progress. */
export async function whenWritesSettled(): Promise<void> {
	await files?.whenIdle();
}

export async function setupServerServices(
	_token: ServerConnectionToken,
	args: ServerParsedArgs,
	dataDirectory: string,
	disposables: DisposableStore,
): Promise<{ socketServer: SocketServer<RemoteAgentConnectionContext>; instantiationService: IInstantiationService }> {
	const services = new ServiceCollection();
	const productService: IProductService = { _serviceBrand: undefined, ...product };
	const environment = new ServerEnvironmentService(args, productService);
	const log = disposables.add(new LogService(new FileLogger(path.join(dataDirectory, 'logs'), 'server')));
	services.set(IProductService, productService);
	services.set(IEnvironmentService, environment);
	services.set(INativeEnvironmentService, environment);
	services.set(ILogService, log);
	services.set(ITelemetryService, NullTelemetryService);
	services.set(IConfigurationService, {
		getValue: () => undefined,
		onDidChangeConfiguration: Event.None,
	} as unknown as IConfigurationService);
	const instantiationService = new InstantiationService(services);
	services.set(
		IServerLifetimeService,
		instantiationService.createInstance(ServerLifetimeService, { enableAutoShutdown: false }, code => process.exit(code)),
	);

	const recovery = new RecoveryStore(path.join(dataDirectory, 'recovery'));
	files = new RecoverableFileSystemProvider(log, recovery, userDirectory(dataDirectory));
	const socketServer = new SocketServer<RemoteAgentConnectionContext>();
	socketServer.registerChannel(REMOTE_FILE_SYSTEM_CHANNEL_NAME, disposables.add(new FileSystemChannel(files, log, environment)));
	socketServer.registerChannel(ENVIRONMENT_CHANNEL, new EnvironmentChannel());
	socketServer.registerChannel(RECOVERY_CHANNEL, new RecoveryChannel(recovery));
	socketServer.registerChannel(SEARCH_CHANNEL, new SearchChannel());
	socketServer.registerChannel(TERMINAL_CHANNEL, new TerminalChannel(log, productService));
	// Next to the server's socket, because this folder is private and its path fits in the length limit.
	const askpass = disposables.add(new Askpass(path.join(path.dirname(args['socket-path']!), 'a'), import.meta.dirname));
	await askpass.listen();
	socketServer.registerChannel(GIT_CHANNEL, new GitChannel(new TrustStore(trustedFoldersFile(dataDirectory)), askpass, log));
	return { socketServer, instantiationService };
}

class EnvironmentChannel implements IServerChannel<RemoteAgentConnectionContext> {
	async call<T>(_context: RemoteAgentConnectionContext, command: string): Promise<T> {
		if (command !== 'userHome') {
			throw new Error(`Unknown command ${command}`);
		}
		return os.homedir() satisfies string as T;
	}

	listen<T>(): Event<T> {
		throw new Error('The channel has no events');
	}
}

class RecoveryChannel implements IServerChannel<RemoteAgentConnectionContext> {
	constructor(private readonly recovery: RecoveryStore) {}

	async call<T>(_context: RemoteAgentConnectionContext, command: string, argument?: unknown): Promise<T> {
		switch (command) {
			case 'take':
				return (await this.recovery.take()) satisfies RecoveredFile[] as T;
			case 'preserve': {
				const { file, content } = argument as { file?: unknown; content?: unknown };
				if (typeof file !== 'string' || typeof content !== 'string' || !path.isAbsolute(file)) {
					throw new Error('Invalid data to keep');
				}
				await this.recovery.add(file, Buffer.from(content));
				return undefined as T;
			}
			default:
				throw new Error(`Unknown command ${command}`);
		}
	}

	listen<T>(): Event<T> {
		throw new Error('The channel has no events');
	}
}
