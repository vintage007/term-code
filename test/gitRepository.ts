import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Ustawienia osoby uruchamiającej testy, np. podpisywanie commitów, nie mogą zmienić ich wyniku. */
const ENVIRONMENT = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

/** Repozytorium Gita na potrzeby testu. */
export interface TestRepository {
	readonly git: (...args: string[]) => string;
	readonly write: (name: string, content: string | Buffer) => void;
	readonly read: (name: string) => string;
	/** Skrócony wynik `git status`, np. `M  a.txt`. */
	readonly status: () => string[];
}

/**
 * Skrypt, który uruchamia Git, np. zaczep. Leży w katalogu tymczasowym, bo dysk w pamięci, na którym działają testy całego
 * programu, w kontenerze nie pozwala niczego uruchamiać. Nazwa pliku to nazwa zaczepu.
 */
export function createScript(
	name: string,
	content: string,
): { readonly folder: string; readonly file: string; readonly remove: () => void } {
	const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'tc-skrypt-')),
		file = path.join(folder, name);
	fs.writeFileSync(file, `#!/bin/sh\n${content}\n`, { mode: 0o755 });
	return { folder, file, remove: () => fs.rmSync(folder, { recursive: true, force: true }) };
}

/** Zakłada repozytorium w katalogu i zatwierdza w nim wszystko, co już tam jest. */
export function createRepository(folder: string): TestRepository {
	const git = (...args: string[]): string => execFileSync('git', args, { cwd: folder, encoding: 'utf8', env: ENVIRONMENT, stdio: 'pipe' });
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'Tester');
	git('config', 'user.email', 'tester@example.com');
	// Git z Xcode dołącza pęk kluczy mimo wyłączonych ustawień. Test zapisałby w nim hasło albo otworzył okno systemowe.
	git('config', 'credential.helper', '');
	if (fs.readdirSync(folder).length > 1) {
		git('add', '-A');
		git('commit', '-q', '-m', 'Początek');
	}
	return {
		git,
		write: (name, content) => {
			fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
			fs.writeFileSync(path.join(folder, name), content);
		},
		read: name => fs.readFileSync(path.join(folder, name), 'utf8'),
		status: () => git('status', '--porcelain', '-uall').split('\n').filter(Boolean),
	};
}
