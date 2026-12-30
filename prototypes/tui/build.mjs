import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import path from 'node:path';

const vscode = path.resolve(import.meta.dirname, '../../lib/vscode');
rmSync('out', { recursive: true, force: true });
mkdirSync('out/assets', { recursive: true });
mkdirSync('out/projekt/src', { recursive: true });

await build({
	entryPoints: { own: 'src/own.ts', ink: 'src/ink.tsx', tk: 'src/tk.ts' },
	outdir: 'out', outExtension: { '.js': '.mjs' },
	bundle: true, platform: 'node', format: 'esm', target: 'node24', jsx: 'automatic', logLevel: 'warning',
	define: { 'process.env.NODE_ENV': '"production"', 'process.env.DEV': '"false"' },
	alias: { vs: path.join(vscode, 'src/vs'), 'react-devtools-core': './src/empty.ts' },
	// terminal-kit loads its files dynamically, so it cannot be bundled.
	external: ['terminal-kit'],
	// CommonJS libraries in an ESM bundle need `require` for Node modules.
	banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
cpSync('node_modules/vscode-oniguruma/release/onig.wasm', 'out/assets/onig.wasm');
cpSync(path.join(vscode, 'extensions/theme-defaults/themes'), 'out/assets/themes', { recursive: true });
cpSync(path.join(vscode, 'extensions/typescript-basics/syntaxes/TypeScript.tmLanguage.json'), 'out/assets/TypeScript.tmLanguage.json');
// A sample folder to open: a large file from VS Code and a file with difficult characters.
cpSync(path.join(vscode, 'src/vs/editor/common/model/textModel.ts'), 'out/projekt/src/textModel.ts');
cpSync('fixtures/znaki.ts', 'out/projekt/src/znaki.ts');
