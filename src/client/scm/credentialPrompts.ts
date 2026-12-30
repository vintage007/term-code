import type { ServerConnection } from '../connection.js';
import { Disposable } from '../../upstream/editor.js';
import type { IInputBox, IQuickInputService, IQuickPick, IQuickPickItem } from '../../upstream/quickInput.js';

interface Prompt {
	readonly id: number;
	readonly text: string;
}

interface PromptInput<T> {
	readonly input: T;
	/** Odpowiedź, gdy użytkownik zatwierdził okno. */
	readonly read: () => string | undefined;
}

export interface PromptDescription {
	readonly kind: 'text' | 'password' | 'confirm';
	readonly title: string;
	readonly placeholder: string;
}

/** Rozpoznaje pytanie po treści, bo Git i SSH przekazują tylko ją. Nieznane pytanie może dotyczyć hasła, więc go nie widać. */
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
	return { kind: 'password', title, placeholder: /passphrase/i.test(title) ? 'Passphrase' : /password/i.test(title) ? 'Password' : '' };
}

/**
 * Pyta użytkownika o to, czego potrzebują Git i SSH: login, hasło, hasło do klucza albo zgodę na połączenie z nowym
 * serwerem. Odpowiada `askpass.ts` z rozszerzenia Git w VS Code. Odpowiedzi nigdzie nie zapisuje.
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

	/** Dwa polecenia mogą pytać naraz, a na ekranie mieści się jedno pytanie. */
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
			// Serwer odrzucił odpowiedź, np. za długą. Bez odmowy Git czekałby na następną.
			await this.connection.git('answer', { id, answer: undefined }).catch(() => undefined);
		}
	}

	private show(prompt: PromptDescription): { readonly answer: Promise<string | undefined>; readonly close: () => void } {
		const { input, read } = prompt.kind === 'confirm' ? this.createConfirmation() : this.createField(prompt.kind === 'password');
		input.title = prompt.title;
		input.placeholder = prompt.placeholder;
		input.ignoreFocusOut = true;
		const answer = new Promise<string | undefined>(resolve => {
			input.onDidAccept(() => {
				resolve(read());
				input.hide();
			});
			input.onDidHide(() => {
				resolve(undefined);
				input.dispose();
			});
		});
		input.show();
		return { answer, close: () => input.hide() };
	}

	/** Pytanie pojawia się w trakcie pracy, więc przypadkowy Enter musi oznaczać odmowę. W VS Code pierwsze jest „yes”. */
	private createConfirmation(): PromptInput<IQuickPick<IQuickPickItem>> {
		const input = this.quickInput.createQuickPick<IQuickPickItem>(),
			yes = { label: 'yes' };
		input.items = [{ label: 'no' }, yes];
		return { input, read: () => (input.activeItems[0] === yes ? yes.label : undefined) };
	}
	private createField(isPassword: boolean): PromptInput<IInputBox> {
		const input = this.quickInput.createInputBox();
		input.password = isPassword;
		// Skopiowany token często kończy się nowym wierszem.
		return { input, read: () => input.value.replace(/[\r\n]/g, '') };
	}
}
