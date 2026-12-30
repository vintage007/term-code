// Parts of the program that depend on the platform. The rest of `out/` is shared, so packages for all platforms come from one build.
import { cpSync } from 'node:fs';
import path from 'node:path';

const packages = path.join(import.meta.dirname, '../node_modules');

/** Copies the prebuilt native files of one platform, e.g. `linux-x64`. The other platforms in these packages take over 80 MB. */
export function copyNative(platform, target) {
	// Statically linked, so it does not depend on the glibc version.
	cpSync(path.join(packages, '@vscode/ripgrep-universal/bin', platform, 'rg'), path.join(target, 'bin/rg'));
	for (const entry of ['package.json', 'lib', `prebuilds/${platform}`]) {
		cpSync(path.join(packages, 'node-pty', entry), path.join(target, 'node_modules/node-pty', entry), {
			recursive: true,
			filter: file => !/\.(map|test\.js)$/.test(file),
		});
	}
}
