import type { GitCommit } from '../../shared/protocol.js';
import { askTagName, askText } from './branchName.js';
import type { CommitRange } from './commitList.js';
import { startAction, type GitHost } from './gitHost.js';
import type { GitRepository } from './gitRepository.js';
import * as messages from './messages.js';
import { pickRef } from './refPicker.js';

export interface CommitActionsHost extends GitHost {
	/** Opis usuniętego commita wraca do pola, żeby można go było poprawić. */
	restoreMessage(message: string): void;
	/** Pokazuje listę plików, którymi różnią się commity. */
	showComparison(range: CommitRange): Promise<void>;
}
type Target = Pick<GitCommit, 'id' | 'message'>;

/**
 * Działania na wybranym commicie. „Cherry Pick”, tag, porównanie i cofanie są z `commands.ts` w VS Code, a „Revert” i
 * „Reset” są nasze. Bez wybranego commita pytają o jego identyfikator, jak „Git: Cherry Pick...” w VS Code.
 */
export class CommitActions {
	constructor(
		private readonly repository: GitRepository,
		private readonly host: CommitActionsHost,
	) {}

	revert(commit?: GitCommit): Promise<void> {
		return this.on(commit, async target => {
			if (await this.copy('revert', target)) {
				this.host.showStatus(`Reverted ${messages.describeCommit(target)}`);
			}
		});
	}
	cherryPick(commit?: GitCommit): Promise<void> {
		return this.on(commit, async target => {
			if (await this.copy('cherryPick', target)) {
				this.host.showStatus(`Cherry-picked ${messages.describeCommit(target)}`);
			}
		});
	}
	/** Zwraca `false`, gdy użytkownik zrezygnował. */
	private async copy(action: 'revert' | 'cherryPick', { id }: Target): Promise<boolean> {
		if ((await this.repository[action](id, false)) === 'done') {
			return true;
		}
		if (!(await this.host.ask(messages.copyMergeQuestion(action === 'revert' ? 'Revert' : 'Cherry Pick')))) {
			return false;
		}
		await this.repository[action](id, true);
		return true;
	}

	reset(commit?: GitCommit): Promise<void> {
		return this.on(commit, async target => {
			const label = messages.describeCommit(target),
				answer = await this.host.ask(messages.resetQuestion(this.repository.head?.branch, label));
			if (answer) {
				await this.repository.reset(target.id, answer === messages.KEEP_CHANGES);
				this.host.showStatus(`Reset to ${label}`);
			}
		});
	}

	async undo(): Promise<void> {
		if (!(await startAction(this.repository, this.host))) {
			return;
		}
		let undone = await this.repository.undoCommit(false);
		if (undone === 'merge') {
			if (!(await this.host.ask(messages.UNDO_MERGE_QUESTION))) {
				return;
			}
			undone = await this.repository.undoCommit(true);
		}
		if (undone !== 'merge') {
			this.host.restoreMessage(undone.message);
			this.host.showStatus(`Undone: ${messages.subjectOf(undone.message)}`);
		}
	}

	/** Bez commita tag wskazuje bieżące miejsce w historii. */
	async createTag(commit?: GitCommit): Promise<void> {
		if (!(await startAction(this.repository, this.host))) {
			return;
		}
		const { quickInput } = this.host,
			taken = this.repository.refs().then(({ refs }) => new Set(refs.filter(({ type }) => type === 'tag').map(({ name }) => name))),
			name = await askTagName(quickInput, taken),
			// VS Code tworzy tag także wtedy, gdy ktoś zrezygnuje przy drugim pytaniu.
			message = name === undefined ? undefined : await askText(quickInput, messages.TAG_MESSAGE_PROMPT, 'Message');
		if (name !== undefined && message !== undefined) {
			await this.repository.createTag(name, message || undefined, commit?.id);
			this.host.showStatus(`Created tag ${name}`);
		}
	}

	compare(commit?: GitCommit): Promise<void> {
		return this.on(commit, async target => {
			const choice = await pickRef(this.host.quickInput, 'Select a reference to compare with', this.repository.refs()),
				ref = choice?.ref;
			if (ref?.commit) {
				await this.showDifferences({ id: ref.commit, label: ref.name }, target);
			}
		});
	}
	compareWithRemote(commit?: GitCommit): Promise<void> {
		return this.on(commit, async target => {
			const { upstream } = this.repository.head ?? {},
				name = upstream && `${upstream.remote}/${upstream.name}`,
				{ refs } = await this.repository.refs(),
				remote = refs.find(ref => ref.type === 'remoteBranch' && ref.name === name);
			if (remote?.commit) {
				await this.showDifferences({ id: remote.commit, label: remote.name }, target);
			} else {
				this.host.notify(messages.noRemoteToCompare);
			}
		});
	}
	private async showDifferences(original: { readonly id: string; readonly label: string }, { id }: Target): Promise<void> {
		const label = messages.shortId(id);
		if (original.id === id) {
			this.host.notify(messages.noDifferences(original.label, label));
			return;
		}
		await this.host.showComparison({
			original: original.id,
			modified: id,
			label: `${original.label} ↔ ${label}`,
			sideLabels: [original.label, label],
		});
	}

	private async on(commit: GitCommit | undefined, action: (target: Target) => Promise<void>): Promise<void> {
		if (!(await startAction(this.repository, this.host))) {
			return;
		}
		const id = commit?.id ?? (await askText(this.host.quickInput, messages.COMMIT_HASH_PROMPT, 'Commit Hash'));
		if (id) {
			await action(commit ?? { id, message: '' });
		}
	}
}
