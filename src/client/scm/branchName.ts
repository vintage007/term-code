import type { IQuickInputService } from '../../upstream/quickInput.js';
import * as messages from './messages.js';

/** Zamienia znaki, których Git nie przyjmuje w nazwie gałęzi. Wyrażenie jest z `commands.ts` w VS Code. */
export const sanitizeBranchName = (name: string): string =>
	name
		.trim()
		.replace(/^-+/, '')
		.replace(/^\.|\/\.|\.\.|~|\^|:|\/$|\.lock$|\.lock\/|\\|\*|\s|^\s*$|\.$|\[|\]$/g, '-');

/** Pyta o nazwę nowej gałęzi i od razu mówi, gdy będzie inna niż wpisana albo jest już zajęta. */
export async function askBranchName(quickInput: IQuickInputService, existing: Promise<ReadonlySet<string>>): Promise<string | undefined> {
	const input = quickInput.createInputBox();
	let taken: ReadonlySet<string> = new Set();
	const validate = (): void => {
		const name = input.value && sanitizeBranchName(input.value);
		input.validationMessage = taken.has(name)
			? messages.branchExists(name)
			: name === input.value
				? undefined
				: messages.changedBranchName(name);
	};
	input.title = messages.BRANCH_NAME_PROMPT;
	input.placeholder = 'Branch name';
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
