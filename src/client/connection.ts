import * as net from 'node:net';
import { SERVER_START_TIMEOUT_MS } from '../shared/limits.js';
import {
	ENVIRONMENT_CHANNEL,
	GIT_CHANNEL,
	RECOVERY_CHANNEL,
	REMOTE_AUTHORITY,
	SEARCH_CHANNEL,
	TERMINAL_CHANNEL,
	type EnvironmentChannelCommands,
	type GitChannelCommands,
	type GitChannelEvents,
	type RecoveryChannelCommands,
	type SearchChannelCommands,
	type SearchChannelEvents,
	type TerminalChannelCommands,
	type TerminalChannelEvents,
} from '../shared/protocol.js';
import { NullLogService, type ILogService } from '../upstream/log.js';
import {
	connectRemoteAgentManagement,
	DiskFileSystemProviderClient,
	FileService,
	makeRawSocketHeaders,
	NodeSocket,
	product,
	REMOTE_FILE_SYSTEM_CHANNEL_NAME,
	RemoteConnectionType,
	RemoteSocketFactoryService,
	Schemas,
	SignService,
	URI,
	WebSocketRemoteConnection,
	type CancellationToken,
	type Event,
	type IChannel,
	type IFileService,
	type ISocket,
	type ISocketFactory,
} from '../upstream/remote.js';

export interface ConnectionOptions {
	readonly socketPath: string;
	readonly token: string;
	/** The server's file system is case-sensitive. */
	readonly pathCaseSensitive: boolean;
}

export interface ServerConnection {
	readonly files: IFileService;
	environment<K extends keyof EnvironmentChannelCommands>(
		command: K,
		args: EnvironmentChannelCommands[K]['args'],
	): Promise<EnvironmentChannelCommands[K]['result']>;
	recovery<K extends keyof RecoveryChannelCommands>(
		command: K,
		args: RecoveryChannelCommands[K]['args'],
	): Promise<RecoveryChannelCommands[K]['result']>;
	search<K extends keyof SearchChannelCommands>(
		command: K,
		args: SearchChannelCommands[K]['args'],
		token?: CancellationToken,
	): Promise<SearchChannelCommands[K]['result']>;
	/** Work on the server lasts from the first listener until the last one is unregistered. */
	onSearchEvent<K extends keyof SearchChannelEvents>(
		event: K,
		args: SearchChannelEvents[K]['args'],
	): Event<SearchChannelEvents[K]['event']>;
	terminal<K extends keyof TerminalChannelCommands>(command: K, args: TerminalChannelCommands[K]['args']): Promise<void>;
	onTerminalEvent<K extends keyof TerminalChannelEvents>(
		event: K,
		args: TerminalChannelEvents[K]['args'],
	): Event<TerminalChannelEvents[K]['event']>;
	git<K extends keyof GitChannelCommands>(command: K, args: GitChannelCommands[K]['args']): Promise<GitChannelCommands[K]['result']>;
	onGitEvent<K extends keyof GitChannelEvents>(event: K, args: GitChannelEvents[K]['args']): Event<GitChannelEvents[K]['event']>;
	dispose(): void;
}

/** The address of a file on the server. */
export const serverUri = (path: string): URI => URI.from({ scheme: Schemas.vscodeRemote, authority: REMOTE_AUTHORITY, path });

/** The VS Code protocol works over any socket; we use a Unix socket instead of a TCP port. */
class UnixSocketFactory implements ISocketFactory<RemoteConnectionType.WebSocket> {
	constructor(private readonly socketPath: string) {}

	supports(): boolean {
		return true;
	}

	connect(_target: WebSocketRemoteConnection, path: string, query: string, debugLabel: string): Promise<ISocket> {
		return new Promise((resolve, reject) => {
			const socket = net.createConnection({ path: this.socketPath }, () => socket.write(makeRawSocketHeaders(path, query, debugLabel)));
			let received = Buffer.alloc(0);
			const onData = (data: Buffer): void => {
				received = Buffer.concat([received, data]);
				const end = received.indexOf('\r\n\r\n');
				if (end < 0) {
					return;
				}
				socket.off('data', onData).off('error', reject).off('close', onClose);
				socket.pause();
				const rest = received.subarray(end + 4);
				if (rest.length) {
					socket.unshift(rest);
				}
				resolve(new NodeSocket(socket, debugLabel));
				socket.resume();
			};
			const onClose = (): void => reject(new Error('The server closed the connection'));
			socket.on('data', onData).once('error', reject).once('close', onClose);
		});
	}
}

export async function connect(
	{ socketPath, token, pathCaseSensitive }: ConnectionOptions,
	log: ILogService = new NullLogService(),
): Promise<ServerConnection> {
	const sockets = new RemoteSocketFactoryService();
	sockets.register(RemoteConnectionType.WebSocket, new UnixSocketFactory(socketPath));
	let timer: NodeJS.Timeout | undefined;
	const timeout = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error('The server is not responding')), SERVER_START_TIMEOUT_MS);
	});
	const connection = await Promise.race([
		timeout,
		connectRemoteAgentManagement(
			{
				commit: product.commit,
				quality: product.quality,
				addressProvider: { getAddress: async () => ({ connectTo: new WebSocketRemoteConnection('localhost', 0), connectionToken: token }) },
				remoteSocketFactoryService: sockets,
				signService: new SignService(),
				logService: log,
				ipcLogger: null,
			},
			REMOTE_AUTHORITY,
			'renderer',
		),
	]).finally(() => clearTimeout(timer));

	const files = new FileService(log);
	const channel = (name: string): IChannel => connection.client.getChannel(name);
	files.registerProvider(
		Schemas.vscodeRemote,
		new DiskFileSystemProviderClient(channel(REMOTE_FILE_SYSTEM_CHANNEL_NAME), { pathCaseSensitive }),
	);
	return {
		files,
		environment: (command, args) => channel(ENVIRONMENT_CHANNEL).call(command, args),
		recovery: (command, args) => channel(RECOVERY_CHANNEL).call(command, args),
		search: (command, args, token) => channel(SEARCH_CHANNEL).call(command, args, token),
		onSearchEvent: (event, args) => channel(SEARCH_CHANNEL).listen(event, args),
		terminal: (command, args) => channel(TERMINAL_CHANNEL).call(command, args),
		onTerminalEvent: (event, args) => channel(TERMINAL_CHANNEL).listen(event, args),
		git: (command, args) => channel(GIT_CHANNEL).call(command, args),
		onGitEvent: (event, args) => channel(GIT_CHANNEL).listen(event, args),
		dispose: () => {
			files.dispose();
			connection.dispose();
		},
	};
}
