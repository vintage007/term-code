import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SettingValues } from '../../src/client/settings/schema.js';
import { registerThemeSetting } from '../../src/client/settings/schema.js';
import { changeSetting, countWildcards, parseSettings, type SettingsOwner } from '../../src/client/settings/settingsFile.js';
import { MAX_SETTING_GLOBS } from '../../src/shared/limits.js';
import { createSettings, PROJECT, PROJECT_FILE, USER_FILE, type TestSettings } from '../settings.js';

registerThemeSetting(['Dark 2026', 'Dark+'], 'Dark 2026');

/** Settings loaded from the given files. */
async function load({ user, project }: { user?: object | string; project?: object | string }): Promise<TestSettings> {
	const test = createSettings(),
		toText = (value: object | string): string => (typeof value === 'string' ? value : JSON.stringify(value));
	if (user !== undefined) {
		test.contents.set(USER_FILE.path, toText(user));
	}
	if (project !== undefined) {
		test.contents.set(PROJECT_FILE.path, toText(project));
	}
	await test.settings.load();
	await test.settings.setFolder(PROJECT);
	return test;
}

describe('settings', () => {
	it('without files have the default values from VS Code', async () => {
		const { settings, errors } = await load({});
		assert.equal(settings.read('files.autoSave'), 'off');
		assert.equal(settings.read('terminal.integrated.scrollback'), 1000);
		assert.equal(settings.editorOptions('plaintext').wordWrap, 'off');
		assert.equal(settings.getValue('editor.tabSize'), 4);
		assert.deepEqual(errors, []);
	});

	it('a project takes precedence over the user, and a language over a general setting', async () => {
		const { settings } = await load({
			user: { 'editor.tabSize': 2, 'files.insertFinalNewline': true, '[python]': { 'editor.tabSize': 8 } },
			project: { 'editor.tabSize': 3 },
		});
		assert.equal(settings.getValue('editor.tabSize'), 3);
		assert.equal(settings.getValue('editor.tabSize', { overrideIdentifier: 'python' }), 8);
		assert.equal(settings.read('files.insertFinalNewline'), true);
	});

	it("closing the folder restores the user's settings and reports a change", async () => {
		const { settings } = await load({ user: { 'editor.tabSize': 2 }, project: { 'editor.tabSize': 3 } });
		const changes: boolean[] = [];
		settings.onDidChangeConfiguration(event => changes.push(event.affectsConfiguration('editor'), event.affectsConfiguration('files')));
		await settings.setFolder(undefined);
		assert.equal(settings.getValue('editor.tabSize'), 2);
		assert.deepEqual(changes, [true, false]);
	});

	it("the user's patterns add to the defaults, and `false` turns them off", async () => {
		const { settings } = await load({ user: { 'files.exclude': { '**/*.log': true, '**/.git': false } } });
		const excludes = settings.read('files.exclude');
		assert.equal(excludes['**/*.log'], true);
		assert.equal(excludes['**/.git'], false);
		assert.equal(excludes['**/.DS_Store'], true);
	});

	it('comments and a trailing comma are allowed, and nested notation works', async () => {
		const { settings, errors } = await load({ user: '{\n  // wcięcia\n  "editor": { "tabSize": 2 },\n}' });
		assert.equal(settings.getValue('editor.tabSize'), 2);
		assert.deepEqual(errors, []);
	});

	describe('errors in the file', () => {
		const cases: readonly (readonly [name: string, text: string, problem: RegExp])[] = [
			['syntax', '{\n  "editor.tabSize": \n}', /^Problem in settings\.json: line 3: /],
			['list instead of an object', '[]', /must contain an object$/],
			['wrong type', '{ "files.trimTrailingWhitespace": "tak" }', /'files\.trimTrailingWhitespace': .*boolean/],
			['wrong value', '{ "files.autoSave": "czasem" }', /'files\.autoSave': .*afterDelay/],
			['out of range', '{ "terminal.integrated.scrollback": 1e9 }', /'terminal\.integrated\.scrollback': .*50000/],
			['unknown theme', '{ "workbench.colorTheme": "Mój" }', /'workbench\.colorTheme': .*Dark\+/],
			['in language settings', '{ "[python]": { "files.autoSave": 1 } }', /'files\.autoSave'/],
			['in nested notation', '{ "files": { "autoSave": 1 } }', /'files\.autoSave'/],
			['pattern', '{ "files.exclude": { "a": 1 } }', /'files\.exclude': invalid value of the pattern 'a'/],
		];
		for (const [name, text, problem] of cases) {
			it(`describes: ${name}`, async () => {
				const { settings, errors } = await load({ user: text });
				assert.equal(errors.length, 1);
				assert.match(errors[0]!, problem);
				assert.equal(settings.read('files.autoSave'), 'off');
				assert.equal(settings.read('files.autoSave', 'python'), 'off');
			});
		}

		it("an invalid value does not break the others, and from a project the user's value replaces it", async () => {
			const { settings, errors } = await load({
				user: { 'files.autoSaveDelay': 50 },
				project: { 'files.autoSaveDelay': 'długo', 'files.insertFinalNewline': true },
			});
			assert.equal(settings.read('files.autoSaveDelay'), 50);
			assert.equal(settings.read('files.insertFinalNewline'), true);
			assert.match(errors.join(), /^Problem in \.vscode\/settings\.json: 'files\.autoSaveDelay'/);
		});

		it('does not judge unknown settings', async () => {
			const { errors } = await load({ user: { 'python.analysis': 5, 'git.enabled': 'tak' }, project: { 'eslint.x': [] } });
			assert.deepEqual(errors, []);
		});

		it('an old theme name still works', async () => {
			const { settings, errors } = await load({ user: { 'workbench.colorTheme': 'Default Dark+' } });
			assert.equal(settings.read('workbench.colorTheme'), 'Dark+');
			assert.deepEqual(errors, []);
		});
	});

	describe('untrusted project', () => {
		for (const [name, project] of [
			['directly', { 'git.confirmSync': false, 'explorer.confirmDragAndDrop': false }],
			['nested', { git: { confirmSync: false }, explorer: { confirmDragAndDrop: false } }],
			['in language settings', { '[plaintext]': { 'git.confirmSync': false, 'explorer.confirmDragAndDrop': false } }],
		] as const) {
			it(`does not turn off confirmation questions: ${name}`, async () => {
				const { settings } = await load({ project });
				for (const language of [undefined, 'plaintext']) {
					assert.equal(settings.read('git.confirmSync', language), true);
					assert.equal(settings.read('explorer.confirmDragAndDrop', language), true);
				}
			});
		}

		it('the user can turn these questions off', async () => {
			const { settings } = await load({ user: { 'git.confirmSync': false } });
			assert.equal(settings.read('git.confirmSync'), false);
		});

		const slow = '**/*a*a*a*a*b';
		for (const key of ['files.exclude', 'search.exclude'] as const) {
			it(`does not stop the program with a slow pattern in ${key}`, () => {
				const parse = (owner: SettingsOwner) => parseSettings(JSON.stringify({ [key]: { [slow]: true } }), owner);
				assert.match(parse('project').problems.join(), /too many wildcards/);
				assert.equal(parse('project').model.getValue(key), undefined);
				assert.deepEqual(parse('user').problems, []);
			});
		}

		it('does not give too many patterns', () => {
			const globs = Object.fromEntries(Array.from({ length: MAX_SETTING_GLOBS + 1 }, (_, i) => [`a${i}`, true]));
			assert.match(parseSettings(JSON.stringify({ 'files.exclude': globs }), 'project').problems.join(), /too many patterns/);
		});

		it("does not change the program's objects through `__proto__`", () => {
			parseSettings('{ "__proto__": { "zly": 1 }, "files.exclude": { "__proto__": true } }', 'project');
			assert.equal(({} as Record<string, unknown>)['zly'], undefined);
		});
	});

	it('counts asterisks only in the worst part of a pattern', () => {
		for (const [glob, count] of [
			['**/node_modules', 1],
			['**/*.test.*', 2],
			['*a*a*a*a*b', 5],
			['{*.a,*.b,*.c,*.d,*.e}', 1],
			['{*a*,b}{*a*,b}*', 5],
			['**/a/**/b/**/c/**', 4],
			['src/*/x*/*', 1],
			['bez', 0],
		] as const) {
			assert.equal(countWildcards(glob), count, glob);
		}
	});

	describe('a change from the program', () => {
		it('keeps comments and layout', () => {
			const text = '{\n\t// moje\n\t"editor.tabSize": 2, // dwa\n}\n';
			assert.equal(
				changeSetting(text, 'files.autoSave', 'afterDelay'),
				'{\n\t// moje\n\t"editor.tabSize": 2,\n\t"files.autoSave": "afterDelay", // dwa\n}\n',
			);
			assert.equal(changeSetting('', 'editor.tabSize', 2), '{\n    "editor.tabSize": 2\n}');
		});

		const update = async (test: TestSettings, key: keyof SettingValues, value: unknown): Promise<string | undefined> => {
			await test.settings.updateValue(key, value);
			return test.contents.get(USER_FILE.path);
		};

		it("goes to the user's file and works right away", async () => {
			const test = await load({});
			assert.equal(await update(test, 'git.confirmSync', false), '{\n    "git.confirmSync": false\n}');
			assert.equal(test.settings.read('git.confirmSync'), false);
		});

		it('goes to the project when the project sets this value', async () => {
			const test = await load({ project: { 'files.autoSave': 'off' } });
			assert.equal(await update(test, 'files.autoSave', 'afterDelay'), undefined);
			assert.equal(test.settings.read('files.autoSave'), 'afterDelay');
			assert.match(test.contents.get(PROJECT_FILE.path)!, /"files\.autoSave":\s*"afterDelay"/);
		});

		it('several changes at once lose none', async () => {
			const test = await load({});
			await Promise.all([
				test.settings.updateValue('git.confirmSync', false),
				test.settings.updateValue('files.autoSave', 'afterDelay'),
				test.settings.updateValue('editor.multiCursorModifier', 'ctrlCmd'),
			]);
			assert.deepEqual(Object.keys(JSON.parse(test.contents.get(USER_FILE.path)!)), [
				'git.confirmSync',
				'files.autoSave',
				'editor.multiCursorModifier',
			]);
		});

		it('does not touch a file with an error or with unsaved changes', async () => {
			const broken = await load({ user: '{ "a": ' });
			await assert.rejects(update(broken, 'git.confirmSync', false), /correct errors/);
			assert.equal(broken.contents.get(USER_FILE.path), '{ "a": ');
			const unsaved = await load({ user: '{}' });
			unsaved.unsaved.add(USER_FILE.path);
			await assert.rejects(update(unsaved, 'git.confirmSync', false), /unsaved changes/);
			assert.equal(unsaved.contents.get(USER_FILE.path), '{}');
			unsaved.unsaved.clear();
			await update(unsaved, 'git.confirmSync', false);
			assert.equal(unsaved.settings.read('git.confirmSync'), false);
		});
	});
});
