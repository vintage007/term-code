// Builds the soak test: the tester in one file and the page with the charts next to it. The program under test is not built here: it comes
// from the image or from `out/`.
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..'),
	outfile = path.resolve(process.argv[2] ?? path.join(root, 'out/test/soak/main.mjs')),
	page = path.join(root, 'test/soak/page');
const common = { bundle: true, logLevel: 'warning' };

await build({
	...common,
	entryPoints: [path.join(root, 'test/soak/main.ts')],
	outfile,
	platform: 'node',
	format: 'esm',
	target: 'node24',
	// The native part of `node-pty` comes from the program.
	external: ['node-pty'],
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});

/** The page is a single file, so that it can be opened from the disk. The tester adds the data. */
const {
	outputFiles: [script],
} = await build({
	...common,
	entryPoints: [path.join(page, 'page.ts')],
	write: false,
	platform: 'browser',
	format: 'iife',
	target: 'es2024',
	minifyWhitespace: true,
});
const html = readFileSync(path.join(page, 'page.html'), 'utf8').replace('/* SCRIPT */', () => script.text);
writeFileSync(path.join(path.dirname(outfile), 'load.html'), html);
