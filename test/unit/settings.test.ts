import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { SettingValues } from '../../src/client/settings/schema.js';
import { registerThemeSetting } from '../../src/client/settings/schema.js';
import { changeSetting, countWildcards, parseSettings, type SettingsOwner } from '../../src/client/settings/settingsFile.js';
import { MAX_SETTING_GLOBS } from '../../src/shared/limits.js';
import { createSettings, PROJECT, PROJECT_FILE, USER_FILE, type TestSettings } from '../settings.js';

registerThemeSetting(['Dark 2026', 'Dark+'], 'Dark 2026');

/** Ustawienia wczytane z podanych plików. */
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

describe('ustawienia', () => {
	it('bez plików mają wartości domyślne z VS Code', async () => {
		const { settings, errors } = await load({});
		assert.equal(settings.read('files.autoSave'), 'off');
		assert.equal(settings.read('terminal.integrated.scrollback'), 1000);
		assert.equal(settings.editorOptions('plaintext').wordWrap, 'off');
		assert.equal(settings.getValue('editor.tabSize'), 4);
		assert.deepEqual(errors, []);
	});

	it('projekt ma pierwszeństwo przed użytkownikiem, a język przed ustawieniem ogólnym', async () => {
		const { settings } = await load({
			user: { 'editor.tabSize': 2, 'files.insertFinalNewline': true, '[python]': { 'editor.tabSize': 8 } },
			project: { 'editor.tabSize': 3 },
		});
		assert.equal(settings.getValue('editor.tabSize'), 3);
		assert.equal(settings.getValue('editor.tabSize', { overrideIdentifier: 'python' }), 8);
		assert.equal(settings.read('files.insertFinalNewline'), true);
	});

	it('zamknięcie katalogu przywraca ustawienia użytkownika i zgłasza zmianę', async () => {
		const { settings } = await load({ user: { 'editor.tabSize': 2 }, project: { 'editor.tabSize': 3 } });
		const changes: boolean[] = [];
		settings.onDidChangeConfiguration(event => changes.push(event.affectsConfiguration('editor'), event.affectsConfiguration('files')));
		await settings.setFolder(undefined);
		assert.equal(settings.getValue('editor.tabSize'), 2);
		assert.deepEqual(changes, [true, false]);
	});

	it('wzorce użytkownika uzupełniają domyślne, a `false` je wyłącza', async () => {
		const { settings } = await load({ user: { 'files.exclude': { '**/*.log': true, '**/.git': false } } });
		const excludes = settings.read('files.exclude');
		assert.equal(excludes['**/*.log'], true);
		assert.equal(excludes['**/.git'], false);
		assert.equal(excludes['**/.DS_Store'], true);
	});

	it('komentarze i przecinek na końcu są dozwolone, a zagnieżdżony zapis działa', async () => {
		const { settings, errors } = await load({ user: '{\n  // wcięcia\n  "editor": { "tabSize": 2 },\n}' });
		assert.equal(settings.getValue('editor.tabSize'), 2);
		assert.deepEqual(errors, []);
	});

	describe('błędy w pliku', () => {
		const cases: readonly (readonly [name: string, text: string, problem: RegExp])[] = [
			['składnia', '{\n  "editor.tabSize": \n}', /^Problem in settings\.json: line 3: /],
			['lista zamiast obiektu', '[]', /must contain an object$/],
			['zły typ', '{ "files.trimTrailingWhitespace": "tak" }', /'files\.trimTrailingWhitespace': .*boolean/],
			['zła wartość', '{ "files.autoSave": "czasem" }', /'files\.autoSave': .*afterDelay/],
			['poza zakresem', '{ "terminal.integrated.scrollback": 1e9 }', /'terminal\.integrated\.scrollback': .*50000/],
			['nieznany motyw', '{ "workbench.colorTheme": "Mój" }', /'workbench\.colorTheme': .*Dark\+/],
			['w ustawieniach języka', '{ "[python]": { "files.autoSave": 1 } }', /'files\.autoSave'/],
			['w zagnieżdżonym zapisie', '{ "files": { "autoSave": 1 } }', /'files\.autoSave'/],
			['wzorzec', '{ "files.exclude": { "a": 1 } }', /'files\.exclude': invalid value of the pattern 'a'/],
		];
		for (const [name, text, problem] of cases) {
			it(`opisuje: ${name}`, async () => {
				const { settings, errors } = await load({ user: text });
				assert.equal(errors.length, 1);
				assert.match(errors[0]!, problem);
				assert.equal(settings.read('files.autoSave'), 'off');
				assert.equal(settings.read('files.autoSave', 'python'), 'off');
			});
		}

		it('błędna wartość nie psuje pozostałych, a z projektu zastępuje ją wartość użytkownika', async () => {
			const { settings, errors } = await load({
				user: { 'files.autoSaveDelay': 50 },
				project: { 'files.autoSaveDelay': 'długo', 'files.insertFinalNewline': true },
			});
			assert.equal(settings.read('files.autoSaveDelay'), 50);
			assert.equal(settings.read('files.insertFinalNewline'), true);
			assert.match(errors.join(), /^Problem in \.vscode\/settings\.json: 'files\.autoSaveDelay'/);
		});

		it('nieznanych ustawień nie ocenia', async () => {
			const { errors } = await load({ user: { 'python.analysis': 5, 'git.enabled': 'tak' }, project: { 'eslint.x': [] } });
			assert.deepEqual(errors, []);
		});

		it('dawna nazwa motywu nadal działa', async () => {
			const { settings, errors } = await load({ user: { 'workbench.colorTheme': 'Default Dark+' } });
			assert.equal(settings.read('workbench.colorTheme'), 'Dark+');
			assert.deepEqual(errors, []);
		});
	});

	describe('niezaufany projekt', () => {
		for (const [name, project] of [
			['wprost', { 'git.confirmSync': false, 'explorer.confirmDragAndDrop': false }],
			['zagnieżdżone', { git: { confirmSync: false }, explorer: { confirmDragAndDrop: false } }],
			['w ustawieniach języka', { '[plaintext]': { 'git.confirmSync': false, 'explorer.confirmDragAndDrop': false } }],
		] as const) {
			it(`nie wyłączy pytań o zgodę: ${name}`, async () => {
				const { settings } = await load({ project });
				for (const language of [undefined, 'plaintext']) {
					assert.equal(settings.read('git.confirmSync', language), true);
					assert.equal(settings.read('explorer.confirmDragAndDrop', language), true);
				}
			});
		}

		it('użytkownik może wyłączyć te pytania', async () => {
			const { settings } = await load({ user: { 'git.confirmSync': false } });
			assert.equal(settings.read('git.confirmSync'), false);
		});

		const slow = '**/*a*a*a*a*b';
		for (const key of ['files.exclude', 'search.exclude'] as const) {
			it(`nie zatrzyma programu wolnym wzorcem w ${key}`, () => {
				const parse = (owner: SettingsOwner) => parseSettings(JSON.stringify({ [key]: { [slow]: true } }), owner);
				assert.match(parse('project').problems.join(), /too many wildcards/);
				assert.equal(parse('project').model.getValue(key), undefined);
				assert.deepEqual(parse('user').problems, []);
			});
		}

		it('nie poda za dużo wzorców', () => {
			const globs = Object.fromEntries(Array.from({ length: MAX_SETTING_GLOBS + 1 }, (_, i) => [`a${i}`, true]));
			assert.match(parseSettings(JSON.stringify({ 'files.exclude': globs }), 'project').problems.join(), /too many patterns/);
		});

		it('nie zmieni obiektów programu przez `__proto__`', () => {
			parseSettings('{ "__proto__": { "zly": 1 }, "files.exclude": { "__proto__": true } }', 'project');
			assert.equal(({} as Record<string, unknown>)['zly'], undefined);
		});
	});

	it('liczy gwiazdki tylko w najgorszej części wzorca', () => {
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

	describe('zmiana z programu', () => {
		it('zachowuje komentarze i układ', () => {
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

		it('trafia do pliku użytkownika i działa od razu', async () => {
			const test = await load({});
			assert.equal(await update(test, 'git.confirmSync', false), '{\n    "git.confirmSync": false\n}');
			assert.equal(test.settings.read('git.confirmSync'), false);
		});

		it('trafia do projektu, gdy to on ustawia tę wartość', async () => {
			const test = await load({ project: { 'files.autoSave': 'off' } });
			assert.equal(await update(test, 'files.autoSave', 'afterDelay'), undefined);
			assert.equal(test.settings.read('files.autoSave'), 'afterDelay');
			assert.match(test.contents.get(PROJECT_FILE.path)!, /"files\.autoSave":\s*"afterDelay"/);
		});

		it('kilka zmian naraz nie gubi żadnej', async () => {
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

		it('nie rusza pliku z błędem ani z niezapisanymi zmianami', async () => {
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
