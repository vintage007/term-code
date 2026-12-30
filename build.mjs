// Buduje klienta i serwer jako dwa samodzielne pliki oraz kopiuje dane (motywy, gramatyki, licencje).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = import.meta.dirname;
const vscode = path.join(root, 'lib/vscode');
const vs = path.join(vscode, 'src/vs');
const out = path.join(root, 'out');
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

const pkg = readJson(path.join(root, 'package.json'));
const upstreamVersion = readJson(path.join(vscode, 'package.json')).version;
const product = {
	nameShort: 'term-code',
	nameLong: 'term-code',
	applicationName: 'term-code',
	dataFolderName: '.term-code',
	serverDataFolderName: '.term-code',
	version: pkg.version,
	// Serwer VS Code odrzuca klienta z innym `commit`, więc obie strony muszą pochodzić z tego samego buildu.
	commit: process.env.TERM_CODE_COMMIT ?? git('rev-parse', 'HEAD'),
	quality: 'stable',
	licenseName: 'MIT',
	vscodeVersion: upstreamVersion,
};

/** Moduły VS Code zastąpione własnymi. Każdy wpis opisuje `.claude/rules/upstream.md`. */
const overrides = {
	'base/browser/window.ts': 'src/upstream/overrides/window.ts',
	'base/node/ripgrep.ts': 'src/upstream/overrides/ripgrep.ts',
	'editor/contrib/find/browser/findOptionsWidget.ts': 'src/client/editor/findWidget.ts',
	'editor/contrib/find/browser/findWidget.ts': 'src/client/editor/findWidget.ts',
	'server/node/serverServices.ts': 'src/server/services.ts',
};

const overridePlugin = {
	name: 'vscode-overrides',
	setup(b) {
		const used = new Set();
		b.onResolve({ filter: /^\.{1,2}\// }, args => {
			const target = path.relative(vs, path.resolve(args.resolveDir, args.path)).replace(/\.js$/, '.ts');
			if (!Object.hasOwn(overrides, target) || !args.importer.startsWith(vs)) {
				return undefined;
			}
			used.add(target);
			return { path: path.join(root, overrides[target]) };
		});
		b.onStart(() => {
			for (const target of Object.keys(overrides)) {
				if (!existsSync(path.join(vs, target))) {
					return { errors: [{ text: `VS Code nie ma już modułu ${target}; popraw podmiany w build.mjs` }] };
				}
			}
			return undefined;
		});
	},
};

/** Moduły VS Code czytają te zmienne przy wczytywaniu, dlatego ustawia je początek pliku, a nie import. */
const banner = [
	'import { createRequire as __createRequire } from "node:module";',
	'const require = __createRequire(import.meta.url);',
	`globalThis._VSCODE_PRODUCT_JSON = ${JSON.stringify(product)};`,
	`globalThis._VSCODE_PACKAGE_JSON = ${JSON.stringify({ version: pkg.version })};`,
	'globalThis._VSCODE_FILE_ROOT = import.meta.dirname;',
].join('\n');

const common = {
	bundle: true,
	platform: 'node',
	format: 'esm',
	target: 'node24',
	logLevel: 'warning',
	sourcemap: 'linked',
	sourcesContent: false,
	alias: {
		vs,
		'vscode-git': path.join(vscode, 'extensions/git/src'),
		vscode: path.join(root, 'src/upstream/overrides/vscodeApi.ts'),
		// Potrzebują ich tylko funkcje Gita, których nie używamy.
		...Object.fromEntries(
			['which', 'file-type', 'byline'].map(name => [name, path.join(root, 'src/upstream/overrides/unusedGitPackages.ts')]),
		),
	},
	tsconfig: path.join(root, 'tsconfig.json'),
	plugins: [overridePlugin],
	// `node-pty` ma część natywną, więc jest kopiowany obok programu. Drugi moduł działa tylko w Windows.
	external: ['node-pty', '@vscode/windows-process-tree'],
	inject: [path.join(root, 'src/upstream/overrides/domGlobals.ts')],
	outExtension: { '.js': '.mjs' },
	banner: { js: banner },
};

/** Copilota nie dołączamy, a drugie służy tylko testom VS Code. */
const EXTENSIONS_WITHOUT_DEFAULTS = new Set(['copilot', 'copilot-chat', 'vscode-api-tests']);

/** Zbiera opisy języków i gramatyk oraz domyślne ustawienia języków z wbudowanych rozszerzeń. To dane; kod rozszerzeń nie jest dołączany. */
function copyLanguages(target) {
	const languages = [],
		grammars = [],
		defaults = {};
	for (const manifest of globSync('extensions/*/package.json', { cwd: vscode }).sort()) {
		const { contributes = {}, name } = readJson(path.join(vscode, manifest));
		if (!EXTENSIONS_WITHOUT_DEFAULTS.has(name)) {
			for (const [language, values] of Object.entries(contributes.configurationDefaults ?? {})) {
				// Kilka rozszerzeń opisuje ten sam język, np. Markdown.
				defaults[language] = { ...defaults[language], ...values };
			}
		}
		if (!contributes.languages && !contributes.grammars) {
			continue;
		}
		const source = path.join(vscode, path.dirname(manifest));
		const copy = file => {
			const relative = path.join(name, file);
			if (!existsSync(path.join(source, file))) {
				return undefined;
			}
			cpSync(path.join(source, file), path.join(target, relative));
			return relative;
		};
		for (const language of contributes.languages ?? []) {
			const { id, extensions, filenames, filenamePatterns, firstLine, aliases, configuration } = language;
			languages.push({
				id,
				extensions,
				filenames,
				filenamePatterns,
				firstLine,
				aliases,
				configuration: configuration && copy(configuration),
			});
		}
		for (const grammar of contributes.grammars ?? []) {
			const { language, scopeName, embeddedLanguages, tokenTypes, injectTo, balancedBracketScopes, unbalancedBracketScopes } = grammar;
			const file = copy(grammar.path);
			if (file) {
				grammars.push({
					language,
					scopeName,
					embeddedLanguages,
					tokenTypes,
					injectTo,
					balancedBracketScopes,
					unbalancedBracketScopes,
					path: file,
				});
			}
		}
	}
	writeFileSync(path.join(target, 'languages.json'), JSON.stringify({ languages, grammars, defaults }));
}

/** Motywy to dane wbudowanego rozszerzenia. Nazwy na liście są w jego osobnym pliku. */
function copyThemes(target) {
	const source = path.join(vscode, 'extensions/theme-defaults'),
		names = readJson(path.join(source, 'package.nls.json'));
	cpSync(path.join(source, 'themes'), target, { recursive: true });
	const themes = readJson(path.join(source, 'package.json')).contributes.themes.map(({ id, label, uiTheme, path: file }) => ({
		id,
		label: names[label.replaceAll('%', '')],
		uiTheme,
		path: path.basename(file),
	}));
	writeFileSync(path.join(target, 'themes.json'), JSON.stringify(themes));
}

/** Tylko budowana platforma: pliki dla Windows zajmują ponad 20 MB. */
function copyNodePty(target) {
	const source = path.join(root, 'node_modules/node-pty'),
		native = `prebuilds/${process.platform}-${process.arch}`;
	for (const entry of ['package.json', 'lib', native]) {
		cpSync(path.join(source, entry), path.join(target, entry), { recursive: true, filter: file => !/\.(map|test\.js)$/.test(file) });
	}
}

function copyAssets() {
	const assets = path.join(out, 'assets');
	mkdirSync(path.join(assets, 'extensions'), { recursive: true });
	copyLanguages(path.join(assets, 'extensions'));
	copyThemes(path.join(assets, 'themes'));
	cpSync(path.join(root, 'node_modules/vscode-oniguruma/release/onig.wasm'), path.join(assets, 'onig.wasm'));
	// Statycznie zlinkowany, więc nie zależy od wersji glibc.
	cpSync(path.join(root, `node_modules/@vscode/ripgrep-universal/bin/${process.platform}-${process.arch}/rg`), path.join(out, 'bin/rg'));
	// Uruchamia je sam Git, więc muszą być osobnymi plikami z prawem wykonywania.
	for (const script of ['askpass.sh', 'ssh.sh']) {
		cpSync(path.join(root, 'src/server', script), path.join(out, script));
	}
	copyNodePty(path.join(out, 'node_modules/node-pty'));
	mkdirSync(path.join(out, 'licenses/vscode'), { recursive: true });
	cpSync(path.join(root, 'licenses'), path.join(out, 'licenses'), { recursive: true });
	cpSync(path.join(root, 'LICENSE'), path.join(out, 'licenses/LICENSE'));
	for (const file of ['LICENSE.txt', 'ThirdPartyNotices.txt']) {
		cpSync(path.join(vscode, file), path.join(out, 'licenses/vscode', file));
	}
	for (const dependency of Object.keys(pkg.dependencies)) {
		// Licencje, których nie ma w pakietach, są w katalogu `licenses`.
		if (existsSync(path.join(root, 'licenses', dependency))) {
			continue;
		}
		const license = globSync(`node_modules/${dependency}/{LICENSE,LICENSE.txt,LICENSE.md,LICENCE}`, { cwd: root })[0];
		if (!license) {
			throw new Error(`Brak pliku licencji w pakiecie ${dependency}`);
		}
		cpSync(path.join(root, license), path.join(out, 'licenses', dependency, 'LICENSE'));
	}
}

rmSync(out, { recursive: true, force: true });
const tests = globSync('test/**/*.test.ts', { cwd: root });
await Promise.all([
	build({
		...common,
		entryPoints: { cli: 'src/cli/main.ts', server: 'src/server/main.ts', askpass: 'src/server/askpassMain.ts' },
		outdir: out,
	}),
	tests.length &&
		build({
			...common,
			entryPoints: tests,
			outdir: path.join(out, 'test'),
			outbase: 'test',
			external: [...common.external, '@xterm/headless', '@xterm/addon-unicode11'],
		}),
	copyAssets(),
]);
