/** The program with a Git repository open. */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { createRepository, type TestRepository } from '../gitRepository.js';
import { KEY, withApp, type App, type Fixture } from './harness.js';

export const files = { 'a.txt': 'raz\ndwa\ntrzy\n', 'b.txt': 'drugi\n', 'src/c.txt': 'trzeci\n' };
export const OPEN_GIT = KEY.ctrl('k') + 'g';
export const text = (app: App): string => app.screen.join('\n');
export const has = (app: App, value: string | RegExp) => (): boolean =>
	typeof value === 'string' ? text(app).includes(value) : value.test(text(app));
export const hasNot = (app: App, value: string | RegExp) => (): boolean => !has(app, value)();
const GRAPH = /^ [⌄›] GRAPH/;
/** The lines of the list of changes without indentation and spacing, e.g. `a.txt M`. */
const changes = (app: App): string[] => {
	const lines = app.screen.slice(1, -1).map(line => line.slice(4).replace(/ *│.*$/, '')),
		first = lines.findIndex(line => /^ [⌄›] \S/.test(line)),
		// Below is the commit history.
		end = lines.findIndex(line => GRAPH.test(line));
	return first < 0
		? []
		: lines
				.slice(first, end < 0 ? undefined : end)
				.filter(line => line.trim())
				.map(line =>
					line
						.trim()
						.replace(/\s+/g, ' ')
						.replace(/ [↶+-]( \+)?(?= \S+$)/, ''),
				);
};
export const shows = (app: App, expected: string[]) => (): boolean => JSON.stringify(changes(app)) === JSON.stringify(expected);

/** This long without drawing means that the program has finished. */
const QUIET_MS = 500;
/**
 * Waits until the program stops drawing; with a drawing loop this never happens. Output lengths must not be compared right after a change
 * on the screen, because a field that has grown requests one more frame.
 */
export const stopsDrawing = (app: App): Promise<void> => {
	let drawn = app.output.length,
		since = Date.now();
	return app.until(() => {
		if (app.output.length !== drawn) {
			drawn = app.output.length;
			since = Date.now();
		}
		return Date.now() - since >= QUIET_MS;
	}, 'end of drawing');
};

/** Saves the approval for running Git in the test folder. */
export function trust({ work, data }: Pick<Fixture, 'work' | 'data'>): void {
	fs.mkdirSync(data, { mode: 0o700 });
	fs.writeFileSync(path.join(data, 'trusted-folders.json'), JSON.stringify({ version: 1, folders: [work] }));
}

interface GitOptions {
	readonly isTrusted?: boolean;
	readonly cols?: number;
	readonly rows?: number;
	readonly command?: readonly string[];

	/** Changes files after the first commit. */
	readonly change?: (repository: TestRepository) => void;
}
export const withRepository = (
	run: (app: App, repository: TestRepository, fixture: Fixture) => Promise<void>,
	{ isTrusted = true, change, ...options }: GitOptions = {},
): Promise<void> => {
	let repository: TestRepository;
	return withApp(files, (app, fixture) => run(app, repository, fixture), {
		...options,
		env: { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' },
		prepare: ({ work, data }) => {
			repository = createRepository(work);
			change?.(repository);
			if (isTrusted) {
				trust({ work, data });
			}
		},
	});
};
export const editAll = (repository: TestRepository): void => {
	repository.write('a.txt', 'raz\nzmiana\ntrzy\n');
	repository.write('b.txt', 'drugi zmieniony\n');
	repository.write('nowy.txt', 'nowy\n');
};
export const ALL = ['⌄ Changes 3', 'a.txt M', 'b.txt M', 'nowy.txt U'];

/** Runs a command from the palette. */
export const run = (command: string): string => KEY.f1 + command + KEY.enter;
export const current = (repository: TestRepository): string => repository.git('branch', '--show-current').trim();
/** Creates an empty repository that pretends to be another server and pushes the current branch to it. */
export const addRemote = (repository: TestRepository, fixture: Fixture, name = 'origin'): string => {
	const remote = path.join(fixture.root, `${name}.git`);
	repository.git('init', '-q', '--bare', '-b', 'main', remote);
	repository.git('remote', 'add', name, remote);
	repository.git('push', '-q', '-u', name, 'HEAD');
	return remote;
};
/** Someone else pushes a commit to the same server. */
export const pushFromElsewhere = (repository: TestRepository, fixture: Fixture, name: string, content: string): void => {
	const other = path.join(fixture.root, 'inny'),
		git = (...args: string[]): string => repository.git('-C', other, '-c', 'user.name=Inny', '-c', 'user.email=inny@example.com', ...args);
	repository.git('clone', '-q', path.join(fixture.root, 'origin.git'), other);
	fs.writeFileSync(path.join(other, name), content);
	git('add', '-A');
	git('commit', '-q', '-m', 'zdalny');
	git('push', '-q', 'origin', 'main');
};
export const commit = (repository: TestRepository, name: string, content: string, message = name): void => {
	repository.write(name, content);
	repository.git('add', '-A');
	repository.git('commit', '-q', '-m', message);
};
