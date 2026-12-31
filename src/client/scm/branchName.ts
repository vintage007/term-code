import type { IQuickInputService } from '../../upstream/quickInput.js';
import * as messages from './messages.js';

/** Replaces characters that Git does not accept in the name of a branch or tag. The expression is from `commands.ts` in VS Code. */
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

/** Asks for a name and says right away when it will differ from the typed one or is already taken. */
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
		// Git itself will then reject a taken name.
		() => undefined,
	);
	try {
		return await answer;
	} finally {
		input.dispose();
	}
}

/** Asks for any text. Without a result the user canceled, and empty text is an answer. */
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
