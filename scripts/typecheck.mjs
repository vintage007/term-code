// Checks the types of our code. VS Code files are analyzed too, but they have their own configuration, so we do not report their errors.
import { spawnSync } from 'node:child_process';

/**
 * This is how much heap Node has on a small CI runner. The same limit everywhere means that an import which, through types, pulls in too
 * much of VS Code breaks the check already on the author's computer.
 */
const MAX_HEAP_MB = 2048;

const { stdout, stderr, status } = spawnSync('node_modules/.bin/tsc', ['--pretty', 'false', '-p', '.'], {
	encoding: 'utf8',
	maxBuffer: 1 << 26,
	env: { ...process.env, NODE_OPTIONS: `--max-old-space-size=${MAX_HEAP_MB}` },
});
const ours = [];
let include = false;
for (const line of stdout.split('\n')) {
	if (/^\S/.test(line)) {
		include = !line.startsWith('lib/vscode/');
	}
	if (include && line) {
		ours.push(line);
	}
}
if (ours.length) {
	console.error(ours.join('\n'));
}
if (status !== 0 && !stdout) {
	console.error(`tsc did not run correctly\n${stderr}`);
	process.exit(1);
}
process.exit(ours.length ? 1 : 0);
