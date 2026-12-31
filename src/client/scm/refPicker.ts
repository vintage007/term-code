import type { GitChannelCommands, GitRef } from '../../shared/protocol.js';
import { MAX_GIT_REFS } from '../../shared/limits.js';
import { matchesFuzzy, type IQuickInputService, type IQuickPickItem, type QuickPickInput } from '../../upstream/quickInput.js';
import { fromNow } from '../../upstream/text.js';
import * as messages from './messages.js';

/** An item that chooses an action instead of a branch, e.g. "Create new branch...". */
export type RefCommand = IQuickPickItem;
interface RefItem extends IQuickPickItem {
	readonly ref: GitRef;
}

export interface RefChoice {
	/** The chosen branch or tag, or an action. */
	readonly ref: GitRef | undefined;
	readonly command: RefCommand | undefined;
	/** The text typed in the field. */
	readonly text: string;
}

const GROUPS = [
	['branch', 'branches'],
	['remoteBranch', 'remote branches'],
	['tag', 'tags'],
] as const;
const DETAIL_SEPARATOR = ' • ';

/** The list of branches and tags in three groups. Corresponds to `createCheckoutItems` and `pickRef` from `commands.ts` in VS Code. */
export async function pickRef(
	quickInput: IQuickInputService,
	placeholder: string,
	refs: Promise<GitChannelCommands['refs']['result']>,
	commands: readonly RefCommand[] = [],
): Promise<RefChoice | undefined> {
	const pick = quickInput.createQuickPick<IQuickPickItem>({ useSeparators: true });
	let items: readonly RefItem[] = [];
	const update = (): void => {
		pick.items = arrange(items, commands, pick.value);
		// The order starts from the most recently changed, so a similar name could come before exactly the one that was typed.
		const exact = items.find(({ label }) => label === pick.value);
		if (exact) {
			pick.activeItems = [exact];
		}
	};
	pick.placeholder = placeholder;
	pick.busy = true;
	update();
	const choice = new Promise<RefChoice | undefined>(resolve => {
		pick.onDidAccept(() => {
			const [item] = pick.activeItems;
			if (item) {
				resolve({ ref: isRefItem(item) ? item.ref : undefined, command: isRefItem(item) ? undefined : item, text: pick.value });
				pick.hide();
			}
		});
		pick.onDidHide(() => resolve(undefined));
	});
	pick.onDidChangeValue(update);
	pick.show();
	try {
		const { refs: found, isIncomplete } = await refs;
		items = GROUPS.flatMap(([type]) => found.filter(ref => ref.type === type).map(toItem));
		update();
		pick.busy = false;
		pick.validationMessage = isIncomplete ? messages.tooManyRefs(MAX_GIT_REFS) : items.length ? undefined : messages.NO_REFS;
		return await choice;
	} finally {
		pick.dispose();
	}
}

const isRefItem = (item: IQuickPickItem): item is RefItem => 'ref' in item;

/** As in VS Code: the actions are at the start, and while typing at the end, and they do not disappear. */
function arrange(items: readonly RefItem[], commands: readonly RefCommand[], filter: string): QuickPickInput[] {
	const groups = GROUPS.flatMap(([type, label]): QuickPickInput[] => {
		const matching = items.flatMap(item => {
			const match = item.ref.type === type ? matchesFuzzy(filter, item.label) : null;
			// The same object, because the list recognizes the selected item by it.
			return match ? [Object.assign(item, { highlights: { label: match } })] : [];
		});
		return matching.length ? [{ type: 'separator', label }, ...matching] : [];
	});
	return filter ? [...groups, ...commands] : [...commands, ...groups];
}

function toItem(ref: GitRef): RefItem {
	const { name, commit = '', date, message, ahead, behind } = ref;
	const details = [
		ahead !== undefined && behind !== undefined ? messages.aheadAndBehind(ahead, behind) : undefined,
		// Git gives the first commit in a repository without a date.
		date === undefined ? commit.slice(0, messages.SHORT_COMMIT_LENGTH) : fromNow(date, true, true),
		message,
	];
	return { ref, label: name, description: details.filter(Boolean).join(DETAIL_SEPARATOR) };
}
