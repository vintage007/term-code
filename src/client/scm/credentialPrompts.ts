import type { ServerConnection } from '../connection.js';
import { Disposable } from '../../upstream/editor.js';
import type { IInputBox, IQuickInputService, IQuickPick, IQuickPickItem } from '../../upstream/quickInput.js';

interface Prompt {
	readonly id: number;
	readonly text: string;
}

interface PromptInput<T> {
	readonly input: T;
	/** The answer when the user confirmed the window. */
	readonly read: () => string | undefined;
}

export interface PromptDescription {
	/** `touch` waits for a hardware key, not for an answer: SSH closes the question itself. */
	readonly kind: 'text' | 'password' | 'confirm' | 'touch';
	readonly title: string;
	readonly placeholder: string;
}

/**
 * Recognizes a question by its text, because Git and SSH pass on nothing else. An unknown question may concern a password, so the answer is
 * not visible.
 */
export function describePrompt(text: string): PromptDescription {
	const title = text.trim().replace(/\s+/g, ' ').replace(/:$/, '');
	if (/\(yes\/no/.test(text)) {
		return {
			kind: 'confirm',
			title: title.replace(/ ?Are you sure you want to continue connecting.*$/, ''),
			placeholder: 'Are you sure you want to continue connecting?',
		};
	}
	if (/^Username\b/.test(title)) {
		return { kind: 'text', title, placeholder: 'Username' };
	}
	if (/^Confirm user presence\b/.test(title)) {
		return { kind: 'touch', title, placeholder: 'Touch your security key, or press Escape to cancel' };
	}
	const placeholder = /passphrase/i.test(title) ? 'Passphrase' : /password/i.test(title) ? 'Password' : /\bPIN\b/.test(title) ? 'PIN' : '';
	return { kind: 'password', title, placeholder };
}

/**
 * Asks the user for what Git and SSH need: a login, a password, a key passphrase or approval to connect to a new server. Corresponds to
 * `askpass.ts` from the Git extension in VS Code. The answers are not saved anywhere.
 */
export class CredentialPrompts extends Disposable {
	private readonly waiting: Prompt[] = [];
	private current: { readonly id: number; readonly close: () => void } | undefined;

	constructor(
		private readonly connection: ServerConnection,
		private readonly quickInput: IQuickInputService,
	) {
		super();
		this._register(
			connection.onGitEvent(
				'prompt',
				undefined,
			)(event => {
				if (event.type === 'ask') {
					this.waiting.push(event);
					this.showNext();
				} else {
					this.end(event.id);
				}
			}),
		);
	}

	/** Two commands may ask at once, and only one question fits on the screen. */
	private showNext(): void {
		const prompt = this.current ? undefined : this.waiting.shift();
		if (!prompt) {
			return;
		}
		const { answer, close } = this.show(describePrompt(prompt.text));
		this.current = { id: prompt.id, close };
		void answer.then(async value => {
			this.current = undefined;
			await this.answer(prompt.id, value);
			this.showNext();
		});
	}

	private end(id: number): void {
		const index = this.waiting.findIndex(prompt => prompt.id === id);
		if (index >= 0) {
			this.waiting.splice(index, 1);
		} else if (this.current?.id === id) {
			this.current.close();
		}
	}

	private async answer(id: number, answer: string | undefined): Promise<void> {
		try {
			await this.connection.git('answer', { id, answer });
		} catch {
			// The server rejected the answer, e.g. because it was too long. Without a refusal Git would wait for another one.
			await this.connection.git('answer', { id, answer: undefined }).catch(() => undefined);
		}
	}

	private show(prompt: PromptDescription): { readonly answer: Promise<string | undefined>; readonly close: () => void } {
		const { input, read } = prompt.kind === 'confirm' ? this.createConfirmation() : this.createField(prompt.kind !== 'text');
		input.title = prompt.title;
		input.placeholder = prompt.placeholder;
		input.ignoreFocusOut = true;
		const answer = new Promise<string | undefined>(resolve => {
			input.onDidAccept(() => {
				if (prompt.kind !== 'touch') {
					resolve(read());
					input.hide();
				}
			});
			input.onDidHide(() => {
				resolve(undefined);
				input.dispose();
			});
		});
		input.show();
		return { answer, close: () => input.hide() };
	}

	/** The question appears while the user works, so an accidental Enter must mean a refusal. In VS Code "yes" comes first. */
	private createConfirmation(): PromptInput<IQuickPick<IQuickPickItem>> {
		const input = this.quickInput.createQuickPick<IQuickPickItem>(),
			yes = { label: 'yes' };
		input.items = [{ label: 'no' }, yes];
		return { input, read: () => (input.activeItems[0] === yes ? yes.label : undefined) };
	}
	private createField(isPassword: boolean): PromptInput<IInputBox> {
		const input = this.quickInput.createInputBox();
		input.password = isPassword;
		// A copied token often ends with a new line.
		return { input, read: () => input.value.replace(/[\r\n]/g, '') };
	}
}
