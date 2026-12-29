// Sprawdza typy naszego kodu. Pliki VS Code też są analizowane, ale mają własną konfigurację, więc ich błędów nie zgłaszamy.
import { spawnSync } from 'node:child_process';

const { stdout, status } = spawnSync('node_modules/.bin/tsc', ['--pretty', 'false', '-p', '.'], { encoding: 'utf8', maxBuffer: 1 << 26 });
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
	console.error('tsc nie uruchomił się poprawnie');
	process.exit(1);
}
process.exit(ours.length ? 1 : 0);
