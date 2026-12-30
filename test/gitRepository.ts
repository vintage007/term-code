import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** The settings of the person running the tests, e.g. commit signing, must not change their result. */
const ENVIRONMENT = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' };

/** A Git repository for a test. */
export interface TestRepository {
	readonly git: (...args: string[]) => string;
	readonly write: (name: string, content: string | Buffer) => void;
	readonly read: (name: string) => string;
	/** The short output of `git status`, e.g. `M  a.txt`. */
	readonly status: () => string[];
}

/**
 * A script run by Git, e.g. a hook. It is in a temporary folder, because the in-memory disk used by the whole-program tests does not allow
 * running anything in a container. The file name is the name of the hook.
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

/** Creates a repository in the folder and commits everything that is already there. */
export function createRepository(folder: string): TestRepository {
	const git = (...args: string[]): string => execFileSync('git', args, { cwd: folder, encoding: 'utf8', env: ENVIRONMENT, stdio: 'pipe' });
	git('init', '-q', '-b', 'main');
	git('config', 'user.name', 'Tester');
	git('config', 'user.email', 'tester@example.com');
	// Git from Xcode adds the keychain despite the disabled settings. The test would save a password in it or open a system window.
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
