/** Changing the configuration while working: settings, themes and shortcuts. */
import * as fs from 'node:fs';
import { KEY } from '../../e2e/harness.js';
import { defineActions, type Session } from '../session.js';

/** Values between which the "person" changes the settings. The actions take into account those that affect the content of files. */
const CHOICES: Readonly<Record<string, readonly unknown[]>> = {
	'editor.tabSize': [2, 4, 8],
	'editor.insertSpaces': [true, false],
	'editor.wordWrap': ['off', 'on'],
	'editor.lineNumbers': ['on', 'relative', 'interval'],
	'editor.cursorSurroundingLines': [0, 3],
	'editor.bracketPairColorization.enabled': [true, false],
	'files.autoSave': ['off', 'off', 'afterDelay', 'onFocusChange'],
	'files.insertFinalNewline': [true, false],
	'files.trimTrailingWhitespace': [false, false],
	'search.smartCase': [true, false],
	'terminal.integrated.scrollback': [200, 1_000, 10_000],
	'git.confirmSync': [true, false],
	'explorer.confirmDragAndDrop': [true, false],
};
const DEFAULT_THEME = 'Dark 2026',
	/** The name on the list and the value of the setting. */
	THEMES = [
		[DEFAULT_THEME, DEFAULT_THEME],
		['Dark Modern', 'Dark Modern'],
		['Light Modern', 'Light Modern'],
		['Light 2026', 'Light 2026'],
		['Dark High Contrast', 'Default High Contrast'],
	] as const;
const RECORDER = 'Press desired key combination';

async function editUserSettings(session: Session, content: string): Promise<void> {
	await session.run(
		'Preferences: Open User Settings (JSON)',
		() => session.user.activeTab === 'settings.json',
		'settings on the active tab',
	);
	await session.replaceContent(session.settingsFile, content);
}
const closeTab = async ({ user }: Session, name: string): Promise<void> =>
	user.press(KEY.ctrl('w'), () => user.activeTab !== name, `closed ${name}`);

export const SETTINGS_ACTIONS = defineActions([
	{
		name: 'settings: edit the settings file',
		weight: 5,
		run: async session => {
			const { random, settings, user } = session;
			for (const [name, values] of Object.entries(CHOICES)) {
				if (random.next() < 0.4) {
					settings[name] = random.pick(values);
				}
			}
			await editUserSettings(session, JSON.stringify(settings, null, 2));
			await closeTab(session, 'settings.json');
			await user.press([], () => !user.has('Problem in settings.json'), 'no message about an error');
		},
	},
	{
		name: 'settings: make a mistake in the file and correct it',
		weight: 1,
		expects: /settings\.json|files\.autoSave/,
		run: async session => {
			const { settings, user } = session,
				correct = JSON.stringify(settings, null, 2);
			await editUserSettings(session, JSON.stringify({ ...settings, 'files.autoSave': 'czasem' }, null, 2));
			await user.until("'files.autoSave'", 'message about the wrong value');
			await editUserSettings(session, correct);
			await closeTab(session, 'settings.json');
		},
	},
	{
		name: 'settings: turn auto save on or off from the palette',
		weight: 2,
		run: async session => {
			const wasOn = session.isAutoSaved;
			await session.run('File: Toggle Auto Save', () => session.isAutoSaved !== wasOn, 'changed setting');
		},
	},
	{
		name: 'settings: write in a file with auto save on',
		weight: 3,
		run: async session => {
			const { project, random, user } = session,
				file = random.pick(project.editable),
				before = project.read(file),
				line = project.line();
			if (session.settings['files.autoSave'] !== 'afterDelay') {
				await session.closeAll();
				if (session.isAutoSaved) {
					await session.run('File: Toggle Auto Save', () => !session.isAutoSaved, 'auto save off');
				}
				await session.run('File: Toggle Auto Save', () => session.settings['files.autoSave'] === 'afterDelay', 'auto save on');
			}
			await session.open(file);
			await user.send(KEY.ctrlHome, line, KEY.enter);
			await session.untilContent(file, session.saved(`${line}\n${before}`));
		},
	},
	{
		name: 'settings: change the color theme',
		weight: 3,
		run: async session => {
			const { random, user } = session,
				[name, theme] = random.pick(THEMES);
			await session.run('Preferences: Color Theme', 'Select Color Theme');
			await user.press(
				[name, KEY.enter],
				() => (session.settings['workbench.colorTheme'] ?? DEFAULT_THEME) === theme && !user.has('Select Color Theme'),
				`theme ${theme}`,
			);
		},
	},
	{
		name: 'settings: change the settings of the project',
		weight: 2,
		run: async session => {
			const { random } = session,
				file = '.vscode/settings.json',
				content = JSON.stringify({ 'files.exclude': { '**/*.tmp': true }, 'editor.rulers': [random.int(80, 120)] }, null, 2);
			await session.run('Preferences: Open Workspace Settings (JSON)', () => session.user.activeTab === 'settings.json');
			await session.replaceContent(file, content);
			await closeTab(session, 'settings.json');
		},
	},
	{
		name: 'settings: add a keyboard shortcut, use it and remove it',
		weight: 2,
		run: async session => {
			const { project, user } = session,
				file = `docs/${project.newFileName('txt')}`,
				text = (): string => (fs.existsSync(session.keybindingsFile) ? fs.readFileSync(session.keybindingsFile, 'utf8') : '');
			project.write(file, 'skrót\n');
			await session.open(file);
			await session.run('Preferences: Open Keyboard Shortcuts', 'Keyboard Shortcuts');
			await user.press([KEY.ctrl('a'), 'uppercase'], 'Transform to Uppercase');
			await user.press(KEY.down, 'Space More', 'focus on the list');
			await user.press(KEY.enter, RECORDER);
			await user.press(KEY.ctrl('k') + 'u', 'ctrl+k u');
			await user.press(KEY.enter, () => !user.has(RECORDER) && text().includes('transformToUppercase'), 'saved shortcut');
			await session.open(file);
			await user.press([KEY.ctrl('a'), KEY.ctrl('k') + 'u'], / {2}SKRÓT *$/);
			await session.save(file, session.saved('SKRÓT\n'));
			await session.run('Preferences: Open Keyboard Shortcuts', 'Keyboard Shortcuts');
			await user.press([KEY.ctrl('a'), 'uppercase'], 'Transform to Uppercase');
			await user.press(KEY.down, 'Space More', 'focus on the list');
			await user.press(KEY.backspace, () => !text().includes('transformToUppercase') && !user.has('Ctrl+K U'), 'removed shortcut');
			await closeTab(session, 'Keyboard Shortcuts');
		},
	},
]);
