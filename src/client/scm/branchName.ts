import type { IQuickInputService } from '../../upstream/quickInput.js';
import * as messages from './messages.js';

/** Zamienia znaki, których Git nie przyjmuje w nazwie gałęzi ani tagu. Wyrażenie jest z `commands.ts` w VS Code. */
export const sanitizeBranchName = (name: string): string =>
	name
		.trim()
		.replace(/^-+/, '')
		.replace(/^\.|\/\.|\.\.|~|\^|:|\/$|\.lock$|\.lock\/|\\|\*|\s|^\s*$|\.$|\[|\]$/g, '-');

interface NameTexts {
	readonly prompt: string;
	readonly placeholder: string;
	readonly exists: (name: string) => string;
	readonly changed: (name: string) => string;
}
const BRANCH: NameTexts = {
	prompt: messages.BRANCH_NAME_PROMPT,
	placeholder: 'Branch name',
	exists: messages.branchExists,
	changed: messages.changedBranchName,
};
const TAG: NameTexts = {
	prompt: messages.TAG_NAME_PROMPT,
	placeholder: 'Tag name',
	exists: messages.tagExists,
	changed: messages.changedTagName,
};

export const askBranchName = (quickInput: IQuickInputService, existing: Promise<ReadonlySet<string>>): Promise<string | undefined> =>
	askName(quickInput, BRANCH, existing);
export const askTagName = (quickInput: IQuickInputService, existing: Promise<ReadonlySet<string>>): Promise<string | undefined> =>
	askName(quickInput, TAG, existing);

/** Pyta o nazwę i od razu mówi, gdy będzie inna niż wpisana albo jest już zajęta. */
async function askName(
	quickInput: IQuickInputService,
	{ prompt, placeholder, exists, changed }: NameTexts,
	existing: Promise<ReadonlySet<string>>,
): Promise<string | undefined> {
	const input = quickInput.createInputBox();
	let taken: ReadonlySet<string> = new Set();
	const validate = (): void => {
		const name = input.value && sanitizeBranchName(input.value);
		input.validationMessage = taken.has(name) ? exists(name) : name === input.value ? undefined : changed(name);
	};
	input.title = prompt;
	input.placeholder = placeholder;
	input.onDidChangeValue(validate);
	const answer = new Promise<string | undefined>(resolve => {
		input.onDidAccept(() => {
			const name = input.value && sanitizeBranchName(input.value);
			if (name && !taken.has(name)) {
				resolve(name);
				input.hide();
			}
		});
		input.onDidHide(() => resolve(undefined));
	});
	input.show();
	void existing.then(
		names => {
			taken = names;
			validate();
		},
		// Zajętą nazwę odrzuci wtedy sam Git.
		() => undefined,
	);
	try {
		return await answer;
	} finally {
		input.dispose();
	}
}

/** Pyta o dowolny tekst. Bez wyniku użytkownik zrezygnował, a pusty tekst jest odpowiedzią. */
export async function askText(quickInput: IQuickInputService, prompt: string, placeholder: string): Promise<string | undefined> {
	const input = quickInput.createInputBox();
	input.title = prompt;
	input.placeholder = placeholder;
	const answer = new Promise<string | undefined>(resolve => {
		input.onDidAccept(() => {
			resolve(input.value.trim());
			input.hide();
		});
		input.onDidHide(() => resolve(undefined));
	});
	input.show();
	try {
		return await answer;
	} finally {
		input.dispose();
	}
}
