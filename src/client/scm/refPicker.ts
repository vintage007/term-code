import type { GitChannelCommands, GitRef } from '../../shared/protocol.js';
import { MAX_GIT_REFS } from '../../shared/limits.js';
import { matchesFuzzy, type IQuickInputService, type IQuickPickItem, type QuickPickInput } from '../../upstream/quickInput.js';
import { fromNow } from '../../upstream/text.js';
import * as messages from './messages.js';

/** Pozycja, która zamiast gałęzi wybiera działanie, np. „Create new branch...”. */
export type RefCommand = IQuickPickItem;
interface RefItem extends IQuickPickItem {
	readonly ref: GitRef;
}

export interface RefChoice {
	/** Wybrana gałąź lub tag albo działanie. */
	readonly ref: GitRef | undefined;
	readonly command: RefCommand | undefined;
	/** Tekst wpisany w polu. */
	readonly text: string;
}

const GROUPS = [
	['branch', 'branches'],
	['remoteBranch', 'remote branches'],
	['tag', 'tags'],
] as const;
const DETAIL_SEPARATOR = ' • ';

/** Lista gałęzi i tagów w trzech grupach. Odpowiada `createCheckoutItems` i `pickRef` z `commands.ts` w VS Code. */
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
		// Kolejność jest od ostatnio zmienionych, więc podobna nazwa mogłaby wyprzedzić dokładnie tę wpisaną.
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

/** Jak w VS Code: działania są na początku, a w trakcie pisania na końcu i nie znikają. */
function arrange(items: readonly RefItem[], commands: readonly RefCommand[], filter: string): QuickPickInput[] {
	const groups = GROUPS.flatMap(([type, label]): QuickPickInput[] => {
		const matching = items.flatMap(item => {
			const match = item.ref.type === type ? matchesFuzzy(filter, item.label) : null;
			// Ten sam obiekt, bo po nim lista rozpoznaje wybraną pozycję.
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
		// Pierwszy commit w repozytorium Git podaje bez daty.
		date === undefined ? commit.slice(0, messages.SHORT_COMMIT_LENGTH) : fromNow(date, true, true),
		message,
	];
	return { ref, label: name, description: details.filter(Boolean).join(DETAIL_SEPARATOR) };
}
