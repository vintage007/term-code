// Części programu zależne od platformy. Reszta `out/` jest wspólna, więc paczki dla wszystkich platform powstają z jednego buildu.
import { cpSync } from 'node:fs';
import path from 'node:path';

const packages = path.join(import.meta.dirname, '../node_modules');

/** Kopiuje gotowe pliki natywne jednej platformy, np. `linux-x64`. Pozostałe platformy w tych pakietach zajmują ponad 80 MB. */
export function copyNative(platform, target) {
	// Statycznie zlinkowany, więc nie zależy od wersji glibc.
	cpSync(path.join(packages, '@vscode/ripgrep-universal/bin', platform, 'rg'), path.join(target, 'bin/rg'));
	for (const entry of ['package.json', 'lib', `prebuilds/${platform}`]) {
		cpSync(path.join(packages, 'node-pty', entry), path.join(target, 'node_modules/node-pty', entry), {
			recursive: true,
			filter: file => !/\.(map|test\.js)$/.test(file),
		});
	}
}
