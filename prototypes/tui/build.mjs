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
	// terminal-kit wczytuje swoje pliki dynamicznie, więc nie da się go dołączyć do pakietu.
	external: ['terminal-kit'],
	// Biblioteki CommonJS w pakiecie ESM potrzebują `require` do modułów Node.
	banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
cpSync('node_modules/vscode-oniguruma/release/onig.wasm', 'out/assets/onig.wasm');
cpSync(path.join(vscode, 'extensions/theme-defaults/themes'), 'out/assets/themes', { recursive: true });
cpSync(path.join(vscode, 'extensions/typescript-basics/syntaxes/TypeScript.tmLanguage.json'), 'out/assets/TypeScript.tmLanguage.json');
// Przykładowy katalog do otwarcia: duży plik z VS Code i plik z trudnymi znakami.
cpSync(path.join(vscode, 'src/vs/editor/common/model/textModel.ts'), 'out/projekt/src/textModel.ts');
cpSync('fixtures/znaki.ts', 'out/projekt/src/znaki.ts');
