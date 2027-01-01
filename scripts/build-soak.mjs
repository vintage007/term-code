// Builds the soak test into one file. The program under test is not built here: it comes from the image or from `out/`.
import { build } from 'esbuild';
import path from 'node:path';

const root = path.join(import.meta.dirname, '..');

await build({
	entryPoints: [path.join(root, 'test/soak/main.ts')],
	outfile: process.argv[2] ?? path.join(root, 'out/test/soak/main.mjs'),
	bundle: true,
	platform: 'node',
	format: 'esm',
	target: 'node24',
	logLevel: 'warning',
	// The native part of `node-pty` comes from the program.
	external: ['node-pty'],
	banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
});
