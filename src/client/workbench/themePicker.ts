import type { IQuickInputService, IQuickPickItem } from '../../upstream/quickInput.js';
import { COLOR_THEME } from '../settings/schema.js';
import type { Settings } from '../settings/settings.js';
import type { Theme, ThemeEntry } from '../theme.js';

const KINDS: Readonly<Record<ThemeEntry['uiTheme'], string>> = {
	'vs-dark': 'dark',
	vs: 'light',
	'hc-black': 'high contrast',
	'hc-light': 'high contrast',
};
const ORDER = Object.keys(KINDS);

/** The list of themes. The selected one is visible right away in the whole window, and canceling restores the previous one. */
export async function pickTheme(theme: Theme, settings: Settings, quickInput: IQuickInputService): Promise<void> {
	const items = theme.entries
		.toSorted((a, b) => ORDER.indexOf(a.uiTheme) - ORDER.indexOf(b.uiTheme) || a.label.localeCompare(b.label))
		.map(({ id, label, uiTheme }): IQuickPickItem => ({ id, label, description: KINDS[uiTheme] }));
	const current = settings.read(COLOR_THEME);
	try {
		const picked = await quickInput.pick(items, {
			placeHolder: 'Select Color Theme (Up/Down Keys to Preview)',
			activeItem: items.find(({ id }) => id === current),
			onDidFocus: ({ id = current }) => void theme.use(id),
		});
		if (picked && picked.id !== current) {
			await settings.updateValue(COLOR_THEME, picked.id);
		}
	} finally {
		await theme.use(settings.read(COLOR_THEME));
	}
}
