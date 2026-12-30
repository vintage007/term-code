import type { GitCheckout, GitCommit, GitLocalChanges, GitOperation, GitRef } from '../../shared/protocol.js';
import { askBranchName, sanitizeBranchName } from './branchName.js';
import { startAction, type GitHost } from './gitHost.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';
import { pickRef, type RefCommand } from './refPicker.js';

const CREATE_BRANCH: RefCommand = { label: '+ Create new branch...' },
	CREATE_BRANCH_FROM: RefCommand = { label: '+ Create new branch from...' };

/** Branches. The questions and the order of steps are as in `commands.ts` from the Git extension in VS Code. */
export class BranchActions {
	constructor(
		private readonly repository: GitRepository,
		private readonly host: GitHost,
	) {}

	async checkout(): Promise<void> {
		if (!(await this.start())) {
			return;
		}
		const choice = await pickRef(this.host.quickInput, 'Select a branch or tag to checkout', this.repository.refs(), [
			CREATE_BRANCH,
			CREATE_BRANCH_FROM,
		]);
		if (choice?.ref) {
			await this.switchTo({ ref: refName(choice.ref), newBranch: undefined });
		} else if (choice) {
			await this.createBranch(choice.command === CREATE_BRANCH_FROM, choice.text);
		}
	}

	async create(isFromOtherRef: boolean): Promise<void> {
		if (await this.start()) {
			await this.createBranch(isFromOtherRef);
		}
	}
	/** A branch for a commit that is about to be made. The changes staged for it stay staged. Returns `false` if the user cancels. */
	async createForCommit(): Promise<boolean> {
		const newBranch = (await this.start()) && (await askBranchName(this.host.quickInput, this.branchNames()));
		return newBranch ? this.switchTo({ ref: undefined, newBranch }) : false;
	}
	async createAt({ id }: GitCommit): Promise<void> {
		if (await this.start()) {
			const newBranch = await askBranchName(this.host.quickInput, this.branchNames());
			if (newBranch) {
				await this.switchTo({ ref: { type: 'commit', name: id }, newBranch });
			}
		}
	}
	/** The files go back to the state from this commit, and following commits belong to no branch. */
	async checkoutCommit({ id }: GitCommit): Promise<void> {
		if (await this.start()) {
			await this.switchTo({ ref: { type: 'commit', name: id }, newBranch: undefined });
		}
	}

	async delete(): Promise<void> {
		const head = await this.start();
		if (!head) {
			return;
		}
		const refs = this.repository.refs().then(({ refs: all, isIncomplete }) => ({
			refs: all.filter(({ type, name }) => type === 'branch' && name !== head.branch),
			isIncomplete,
		}));
		const name = (await pickRef(this.host.quickInput, 'Select a branch to delete', refs))?.ref?.name;
		if (name === undefined) {
			return;
		}
		if ((await this.repository.deleteBranch(name, false)) === 'notMerged') {
			if (!(await this.host.ask(messages.deleteUnmergedQuestion(name)))) {
				return;
			}
			await this.repository.deleteBranch(name, true);
		}
		this.host.showStatus(`Deleted branch ${name}`);
	}

	async popStash(): Promise<void> {
		if (await this.start()) {
			await this.repository.popStash();
			this.host.showStatus('Restored the latest stash');
		}
	}

	/** Abandons an operation held up by a conflict. */
	async abort(operation: GitOperation): Promise<void> {
		const head = await this.start();
		if (!head) {
			return;
		}
		if (head.operation !== operation) {
			this.host.notify(messages.noOperation(operation));
			return;
		}
		await this.repository.abort();
	}

	private start(): ReturnType<typeof startAction> {
		return startAction(this.repository, this.host);
	}

	/** `text` is a name already typed on the list of branches. */
	private async createBranch(isFromOtherRef: boolean, text = ''): Promise<void> {
		const { quickInput } = this.host,
			source = isFromOtherRef ? await pickRef(quickInput, 'Select a ref to create the branch from', this.repository.refs()) : undefined;
		if (isFromOtherRef && !source?.ref) {
			return;
		}
		const newBranch = text ? sanitizeBranchName(text) : await askBranchName(quickInput, this.branchNames());
		if (newBranch) {
			await this.switchTo({ ref: source?.ref && refName(source.ref), newBranch });
		}
	}
	private async branchNames(): Promise<ReadonlySet<string>> {
		const { refs } = await this.repository.refs();
		return new Set(refs.filter(({ type }) => type === 'branch').map(({ name }) => name));
	}

	/** Returns `false` when the user canceled. */
	private async switchTo(target: Pick<GitCheckout, 'ref' | 'newBranch'>, localChanges: GitLocalChanges = 'keep'): Promise<boolean> {
		const result = await this.repository.during('checkout', () => this.repository.checkout({ ...target, localChanges }));
		if (result === 'done') {
			if (localChanges === 'stash') {
				this.host.notify(messages.STASHED);
			}
			return true;
		}
		switch (await this.host.ask(messages.BLOCKED_CHECKOUT_QUESTION)) {
			case messages.STASH:
				return this.switchTo(target, 'stash');
			case messages.MIGRATE:
				return this.switchTo(target, 'migrate');
			case messages.FORCE_CHECKOUT:
				return (await this.host.ask(messages.FORCE_CHECKOUT_QUESTION)) !== undefined && this.switchTo(target, 'discard');
			default:
				return false;
		}
	}
}

const refName = ({ type, name }: GitRef): Pick<GitRef, 'type' | 'name'> => ({ type, name });
