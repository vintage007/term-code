/** The program's server and a repository that can be connected to another one that pretends to be another server. */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { startLocalServer, type LocalServer } from '../../src/cli/serverProcess.js';
import { connect, type ServerConnection } from '../../src/client/connection.js';
import type { GitChannelCommands, GitCheckout, GitHead, GitPull, GitRefName } from '../../src/shared/protocol.js';
import { createRepository, type TestRepository } from '../gitRepository.js';

type Arguments<K extends keyof GitChannelCommands> = Omit<GitChannelCommands[K]['args'], 'folder'>;

export class GitServer {
	private constructor(
		readonly root: string,
		readonly server: LocalServer,
		readonly connection: ServerConnection,
	) {}

	static async start(): Promise<GitServer> {
		const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'tc-git-')));
		// The server inherits the environment, and the settings of the person running the tests must not change their result.
		process.env['GIT_CONFIG_GLOBAL'] = process.env['GIT_CONFIG_SYSTEM'] = '/dev/null';
		const server = await startLocalServer(path.resolve('out/server.mjs'), path.join(root, 'data'));
		return new GitServer(root, server, await connect({ ...server, pathCaseSensitive: true }));
	}
	async stop(): Promise<void> {
		this.connection.dispose();
		await this.server.stop();
		fs.rmSync(this.root, { recursive: true, force: true });
	}

	async create(): Promise<Workspace> {
		const folder = fs.mkdtempSync(path.join(this.root, 'repo-'));
		fs.writeFileSync(path.join(folder, 'a.txt'), 'jeden\ndwa\ntrzy\n');
		fs.writeFileSync(path.join(folder, 'b.txt'), 'drugi\n');
		const workspace = new Workspace(this, folder, createRepository(folder));
		await workspace.run('trust', { root: folder });
		return workspace;
	}
}

export class Workspace {
	constructor(
		private readonly host: GitServer,
		readonly folder: string,
		readonly repository: TestRepository,
	) {}

	readonly file = (name: string): string => path.join(this.folder, name);

	run<K extends keyof GitChannelCommands>(command: K, args: Arguments<K>): Promise<GitChannelCommands[K]['result']> {
		return this.host.connection.git(command, { folder: this.folder, ...args });
	}
	async head(): Promise<GitHead> {
		const head = await this.run('head', {});
		if (head.kind !== 'ready') {
			throw new Error(head.kind);
		}
		return head;
	}
	checkout(ref: GitRefName, localChanges: GitCheckout['localChanges'] = 'keep'): Promise<'done' | 'blocked'> {
		return this.run('checkout', { ref, newBranch: undefined, localChanges });
	}
	createBranch(newBranch: string, ref?: GitRefName): Promise<'done' | 'blocked'> {
		return this.run('checkout', { ref, newBranch, localChanges: 'keep' });
	}
	pull(mode: GitPull['mode'] = 'default', evenIfRebased = false): Promise<GitChannelCommands['pull']['result']> {
		return this.run('pull', { mode, evenIfRebased });
	}

	/** Writes a file and commits it. */
	commit(name: string, content: string, message = name): void {
		this.repository.write(name, content);
		this.repository.git('add', '-A');
		this.repository.git('commit', '-q', '-m', message);
	}
	current(): string {
		return this.repository.git('rev-parse', '--abbrev-ref', 'HEAD').trim();
	}
	subjects(revision = 'HEAD'): string[] {
		return this.repository.git('log', '--format=%s', revision).trim().split('\n');
	}

	/** Creates an empty repository that pretends to be another server and pushes the current branch to it. */
	addRemote(name = 'origin'): string {
		const remote = `${this.folder}-${name}.git`;
		this.repository.git('init', '-q', '--bare', '-b', 'main', remote);
		this.repository.git('remote', 'add', name, remote);
		this.repository.git('push', '-q', '-u', name, 'HEAD');
		return remote;
	}
	/** Someone else pushes a commit to the same server. */
	pushFromElsewhere(remote: string, name: string, content: string, branch = 'main'): void {
		const folder = fs.mkdtempSync(path.join(this.host.root, 'inny-')),
			git = (...args: string[]): string =>
				this.repository.git('-C', folder, '-c', 'user.name=Inny', '-c', 'user.email=inny@example.com', ...args);
		git('clone', '-q', remote, '.');
		if (git('branch', '--show-current').trim() !== branch) {
			git('checkout', '-q', '-b', branch);
		}
		fs.writeFileSync(path.join(folder, name), content);
		git('add', '-A');
		git('commit', '-q', '-m', `zdalny ${name}`);
		git('push', '-q', 'origin', branch);
	}
}

export const branch = (name: string): GitRefName => ({ type: 'branch', name });
export const remoteBranch = (name: string): GitRefName => ({ type: 'remoteBranch', name });
export const tag = (name: string): GitRefName => ({ type: 'tag', name });
