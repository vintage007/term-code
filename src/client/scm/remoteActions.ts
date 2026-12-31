import type { GitHead, GitPull, GitUpstream } from '../../shared/protocol.js';
import type { Settings } from '../settings/settings.js';
import { startAction, type GitHost } from './gitHost.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';

const CONFIRM_SYNC = 'git.confirmSync';

type ConnectedHead = GitHead & { readonly branch: string; readonly upstream: GitUpstream };

/**
 * Pulling and pushing commits. The questions and the order of steps are as in `commands.ts` and `repository.ts` from the Git extension in
 * VS Code. The operations run in the background, and `CredentialPrompts` shows the questions about a password.
 */
export class RemoteActions {
	constructor(
		private readonly repository: GitRepository,
		private readonly settings: Settings,
		private readonly host: GitHost,
	) {}

	async fetch(): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_FETCH);
		if (!head) {
			return;
		}
		if (head.remotes.length === 1) {
			await this.transfer(() => this.repository.fetch());
		} else {
			const all = { label: 'Fetch all remotes' };
			const choice = await this.host.quickInput.pick([...head.remotes.map(toItem), all], { placeHolder: 'Select a remote to fetch' });
			if (!choice) {
				return;
			}
			await this.transfer(() => (choice === all ? this.repository.fetchAll() : this.repository.fetch(choice.label)));
		}
		this.host.showStatus('Fetched the latest commits');
	}

	async pull(mode: GitPull['mode'] = 'default'): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_PULL);
		if (!head) {
			return;
		}
		if (!isConnected(head)) {
			this.host.notify(messages.notConnected(head.branch));
		} else if (await this.transfer(() => this.receive(head, mode))) {
			this.host.showStatus(`Pulled from ${nameOf(head.upstream)}`);
		}
	}

	push(): Promise<void> {
		return this.send();
	}

	/**
	 * Makes a commit and pushes it right away. Checks for obstacles and for approval to replace the branch on the server beforehand, so as
	 * not to leave a commit that has nowhere to go. `commit` returns `false` when the commit was not made.
	 */
	async commitAndPush(commit: () => Promise<boolean>, isForced: boolean): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_PUSH);
		if (!head) {
			return;
		}
		if (head.operation && head.operation !== 'merge') {
			this.host.notify(messages.finishFirst(head.operation));
			return;
		}
		if (head.branch === undefined) {
			this.host.notify(messages.NO_BRANCH_TO_PUSH);
			return;
		}
		// A branch that is not on the server yet cannot be overwritten there.
		const overwritten = isForced && isConnected(head) ? head : undefined;
		if (overwritten && !(await this.host.ask(messages.forcePushQuestion(nameOf(overwritten.upstream))))) {
			return;
		}
		if (await commit()) {
			await this.send(overwritten?.branch);
		}
	}

	private async send(overwriteBranch?: string): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_PUSH);
		if (!head) {
			return;
		}
		if (head.branch === undefined) {
			this.host.notify(messages.NO_BRANCH_TO_PUSH);
		} else if (isConnected(head)) {
			await this.transfer(() => this.repository.push(overwriteBranch));
			this.host.showStatus(`Pushed to ${nameOf(head.upstream)}`);
		} else if (await this.host.ask(messages.publishQuestion(head.branch))) {
			await this.publishBranch(head);
		}
	}

	async publish(): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_PUBLISH);
		if (head) {
			await this.publishBranch(head);
		}
	}

	/** Pulls commits from the server and then pushes its own. */
	async sync(): Promise<void> {
		const head = await this.start(messages.NO_REMOTES_TO_PUSH);
		if (!head) {
			return;
		}
		if (!isConnected(head)) {
			// A branch that is not on the server yet can only be pushed.
			await this.push();
			return;
		}
		const { upstream } = head;
		if (!(await this.confirmSync(upstream))) {
			return;
		}
		const isDone = await this.transfer(async () => {
			if (!(await this.receive(head, 'default'))) {
				return false;
			}
			if (this.repository.head?.upstream?.ahead && !isReadOnly(head)) {
				await this.repository.push();
			}
			return true;
		});
		if (isDone) {
			this.host.showStatus(`Synchronized with ${nameOf(upstream)}`);
		}
	}

	private async confirmSync(upstream: GitUpstream): Promise<boolean> {
		if (!this.settings.read(CONFIRM_SYNC)) {
			return true;
		}
		const answer = await this.host.ask(messages.syncQuestion(nameOf(upstream)));
		if (answer === messages.OK_NEVER_AGAIN) {
			// The approval for the sync itself holds also when it could not be remembered.
			await this.settings.updateValue(CONFIRM_SYNC, false).catch(error => this.host.notify(error.message));
		}
		return answer !== undefined;
	}

	/** Returns `false` when the user canceled. */
	private async receive(head: ConnectedHead, mode: GitPull['mode'], evenIfRebased = false): Promise<boolean> {
		const result = await this.repository.pull({ mode, evenIfRebased });
		if (result === 'maybeRebased') {
			return (await this.host.ask(messages.rebasedQuestion(head.branch))) !== undefined && this.receive(head, mode, true);
		}
		if (result === 'diverged') {
			const answer = await this.host.ask(messages.divergedQuestion(head.branch, nameOf(head.upstream)));
			return answer !== undefined && this.receive(head, answer === messages.REBASE ? 'rebase' : 'merge', true);
		}
		return true;
	}

	private async publishBranch(head: GitHead): Promise<void> {
		const remotes = head.remotes.filter(({ isReadOnly: readOnly }) => !readOnly),
			{ branch } = head;
		if (branch === undefined || !head.commit) {
			this.host.notify(messages.NO_BRANCH_TO_PUSH);
			return;
		}
		const placeHolder = `Pick a remote to publish the branch "${branch}" to:`,
			remote = remotes.length === 1 ? remotes[0]!.name : (await this.host.quickInput.pick(remotes.map(toItem), { placeHolder }))?.label;
		if (remote !== undefined) {
			await this.transfer(() => this.repository.publish(remote));
			this.host.showStatus(`Published to ${remote}/${branch}`);
		}
	}

	/** Returns the current branch, if there is something to connect to and nothing else is in progress. */
	private async start(noRemotes: string): Promise<GitHead | undefined> {
		const head = await startAction(this.repository, this.host);
		if (head && !head.remotes.length) {
			this.host.notify(noRemotes);
			return undefined;
		}
		return head;
	}

	private transfer<T>(action: () => Promise<T>): Promise<T> {
		return this.repository.during('sync', action);
	}
}

const nameOf = ({ remote, name }: GitUpstream): string => `${remote}/${name}`;
const toItem = ({ name, url }: GitHead['remotes'][number]): { label: string; description: string | undefined } => ({
	label: name,
	description: url,
});
const isConnected = (head: GitHead): head is ConnectedHead => head.branch !== undefined && head.upstream !== undefined;
/** This server only allows pulling. */
export const isReadOnly = ({ remotes, upstream }: GitHead): boolean =>
	remotes.find(({ name }) => name === upstream?.remote)?.isReadOnly ?? false;
