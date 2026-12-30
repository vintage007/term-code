/** Program z otwartym repozytorium Gita. */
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
/** Wiersze listy zmian bez wcięcia i odstępów, np. `a.txt M`. */
const changes = (app: App): string[] => {
	const lines = app.screen.slice(1, -1).map(line => line.slice(4).replace(/ *│.*$/, '')),
		first = lines.findIndex(line => /^ [⌄›] \S/.test(line)),
		// Niżej jest historia commitów.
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

/** Tyle bez rysowania oznacza, że program skończył. */
const QUIET_MS = 500;
/**
 * Czeka, aż program przestanie rysować; przy pętli rysowania nigdy to nie nastąpi. Długości wyjścia nie wolno porównywać od razu
 * po zmianie na ekranie, bo pole, które urosło, zleca jeszcze jedną klatkę.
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
	}, 'koniec rysowania');
};

/** Zapisuje zgodę na uruchamianie Gita w katalogu testu. */
export function trust({ work, data }: Pick<Fixture, 'work' | 'data'>): void {
	fs.mkdirSync(data, { mode: 0o700 });
	fs.writeFileSync(path.join(data, 'trusted-folders.json'), JSON.stringify({ version: 1, folders: [work] }));
}

interface GitOptions {
	readonly isTrusted?: boolean;
	readonly cols?: number;
	readonly rows?: number;

	/** Zmienia pliki po pierwszym commicie. */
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

/** Uruchamia polecenie z palety. */
export const run = (command: string): string => KEY.f1 + command + KEY.enter;
export const current = (repository: TestRepository): string => repository.git('branch', '--show-current').trim();
/** Zakłada puste repozytorium, które udaje inny serwer, i wysyła do niego bieżącą gałąź. */
export const addRemote = (repository: TestRepository, fixture: Fixture, name = 'origin'): string => {
	const remote = path.join(fixture.root, `${name}.git`);
	repository.git('init', '-q', '--bare', '-b', 'main', remote);
	repository.git('remote', 'add', name, remote);
	repository.git('push', '-q', '-u', name, 'HEAD');
	return remote;
};
/** Ktoś inny wysyła commit na ten sam serwer. */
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
