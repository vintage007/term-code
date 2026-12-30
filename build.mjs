// Builds the client and the server as two self-contained files and copies the data (themes, grammars, licenses).
import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, globSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { copyNative } from './scripts/native.mjs';

const root = import.meta.dirname;
const vscode = path.join(root, 'lib/vscode');
const vs = path.join(vscode, 'src/vs');
const out = path.join(root, 'out');
const readJson = file => JSON.parse(readFileSync(file, 'utf8'));
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();

const pkg = readJson(path.join(root, 'package.json'));
const version = execFileSync(path.join(root, 'scripts/version.sh'), { encoding: 'utf8' }).trim();
const upstreamVersion = readJson(path.join(vscode, 'package.json')).version;
const product = {
	nameShort: 'term-code',
	nameLong: 'term-code',
	applicationName: 'term-code',
	dataFolderName: '.term-code',
	serverDataFolderName: '.term-code',
	version,
	// The VS Code server rejects a client with a different `commit`, so both sides must come from the same build.
	commit: process.env.TERM_CODE_COMMIT ?? git('rev-parse', 'HEAD'),
	quality: 'stable',
	licenseName: 'MIT',
	vscodeVersion: upstreamVersion,
};

/** VS Code modules replaced with our own. Every entry follows `.claude/rules/upstream.md`. */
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
					return { errors: [{ text: `VS Code no longer has the module ${target}; fix the overrides in build.mjs` }] };
				}
			}
			return undefined;
		});
	},
};

/** VS Code modules read these variables while loading, so the start of the file sets them, not an import. */
const banner = [
	'import { createRequire as __createRequire } from "node:module";',
	'const require = __createRequire(import.meta.url);',
	`globalThis._VSCODE_PRODUCT_JSON = ${JSON.stringify(product)};`,
	`globalThis._VSCODE_PACKAGE_JSON = ${JSON.stringify({ version })};`,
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
		// Only Git features that we do not use need them.
		...Object.fromEntries(
			['which', 'file-type', 'byline'].map(name => [name, path.join(root, 'src/upstream/overrides/unusedGitPackages.ts')]),
		),
	},
	tsconfig: path.join(root, 'tsconfig.json'),
	plugins: [overridePlugin],
	// `node-pty` has a native part, so it is copied next to the program. The other module works only on Windows.
	external: ['node-pty', '@vscode/windows-process-tree'],
	inject: [path.join(root, 'src/upstream/overrides/domGlobals.ts')],
	outExtension: { '.js': '.mjs' },
	banner: { js: banner },
};

/** We do not include Copilot, and the other one only serves VS Code tests. */
const EXTENSIONS_WITHOUT_DEFAULTS = new Set(['copilot', 'copilot-chat', 'vscode-api-tests']);

/**
 * Collects the language and grammar descriptions and the default language settings from the built-in extensions. This is data; extension
 * code is not included.
 */
function copyLanguages(target) {
	const languages = [],
		grammars = [],
		defaults = {};
	for (const manifest of globSync('extensions/*/package.json', { cwd: vscode }).sort()) {
		const { contributes = {}, name } = readJson(path.join(vscode, manifest));
		if (!EXTENSIONS_WITHOUT_DEFAULTS.has(name)) {
			for (const [language, values] of Object.entries(contributes.configurationDefaults ?? {})) {
				// Several extensions describe the same language, e.g. Markdown.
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

/** Themes are data of a built-in extension. The names on the list are in a separate file of that extension. */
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

function copyAssets() {
	const assets = path.join(out, 'assets');
	mkdirSync(path.join(assets, 'extensions'), { recursive: true });
	copyLanguages(path.join(assets, 'extensions'));
	copyThemes(path.join(assets, 'themes'));
	cpSync(path.join(root, 'node_modules/vscode-oniguruma/release/onig.wasm'), path.join(assets, 'onig.wasm'));
	// Git itself runs them, so they must be separate files with execute permission.
	for (const script of ['askpass.sh', 'ssh.sh']) {
		cpSync(path.join(root, 'src/server', script), path.join(out, script));
	}
	copyNative(`${process.platform}-${process.arch}`, out);
	mkdirSync(path.join(out, 'licenses/vscode'), { recursive: true });
	cpSync(path.join(root, 'licenses'), path.join(out, 'licenses'), { recursive: true });
	cpSync(path.join(root, 'LICENSE'), path.join(out, 'licenses/LICENSE'));
	for (const file of ['LICENSE.txt', 'ThirdPartyNotices.txt']) {
		cpSync(path.join(vscode, file), path.join(out, 'licenses/vscode', file));
	}
	for (const dependency of Object.keys(pkg.dependencies)) {
		// Licenses missing from the packages are in the `licenses` folder.
		if (existsSync(path.join(root, 'licenses', dependency))) {
			continue;
		}
		const license = globSync(`node_modules/${dependency}/{LICENSE,LICENSE.txt,LICENSE.md,LICENCE}`, { cwd: root })[0];
		if (!license) {
			throw new Error(`Missing license file in the package ${dependency}`);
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
