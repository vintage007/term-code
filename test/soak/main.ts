/**
 * The soak test: a "person" who uses the program for many hours the way people do. Every action is checked on the disk and in Git, and
 * the log of the program must say something about it. Nothing here is mocked: it is the finished program in a real pseudoterminal.
 *
 * It is meant for a release candidate and runs with `docker compose`; `docs/soak-test.md` describes how. It is not a part of `make test`.
 */
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createNumberedFolder, PROGRAM, type Fixture } from '../e2e/harness.js';
import { EDITING_ACTIONS } from './actions/editing.js';
import { FILE_ACTIONS } from './actions/files.js';
import { GIT_ACTIONS, TRUST } from './actions/git.js';
import { SEARCH_ACTIONS } from './actions/search.js';
import { SETTINGS_ACTIONS } from './actions/settings.js';
import { TERMINAL_ACTIONS } from './actions/terminal.js';
import { ENDINGS, WINDOW_ACTIONS } from './actions/window.js';
import { Journal } from './journal.js';
import { LoadMeter } from './load.js';
import { measure } from './processes.js';
import { ProgramLog } from './programLog.js';
import { Project } from './project.js';
import { Random } from './random.js';
import { check, Session, type Action } from './session.js';
import type { Pace } from './user.js';

const ACTIONS: readonly Action[] = [
	...[...FILE_ACTIONS, ...EDITING_ACTIONS, ...SEARCH_ACTIONS, ...GIT_ACTIONS],
	...[...TERMINAL_ACTIONS, ...SETTINGS_ACTIONS, ...WINDOW_ACTIONS],
];
const MINUTE = 60_000;
/** A person works for some time, then there is a short series as fast as the program can handle. */
const PERSON_MINUTES = [20, 40] as const,
	BURST_MINUTES = [2, 5] as const;
const SESSION_MINUTES = [30, 120] as const,
	/** In a burst actions take a fraction of a second, so a session is also limited by their number. */
	SESSION_ACTIONS = [60, 400] as const;
const SESSIONS_PER_PROJECT = 4;
/** Short enough to see a burst, which lasts 2 minutes or more. */
const METRICS_MS = 10_000,
	REPORT_MS = 5 * MINUTE;
/** This many failures in a row mean that the program or the tester does not work at all. */
const MAX_FAILURES_IN_ROW = 10;
const PROMPT = "PS1='$ '\n";
/** VS Code says so whenever an open file or a folder in the tree is deleted. */
const ORDINARY_WARNING = /File Watcher .*watched path got deleted/;

interface Options {
	/** Without a limit the test runs until someone stops it. */
	readonly hours: number | undefined;
	readonly seed: number;
	readonly pace: Pace | 'mixed';
	/** Runs every action once instead of choosing at random. */
	readonly isTour: boolean;
	/** Only the actions whose name matches. */
	readonly only: RegExp;
	readonly logs: string;
	readonly work: string;
	readonly image: string;
}

function readOptions(env: NodeJS.ProcessEnv): Options {
	const number = (name: string, fallback: number): number => {
		const value = env[name] ? Number(env[name]) : fallback;
		check(Number.isFinite(value) && value > 0, `${name} must be a positive number`);
		return value;
	};
	const pace = env['SOAK_PACE'] || 'mixed';
	check(pace === 'mixed' || pace === 'person' || pace === 'burst', 'SOAK_PACE must be mixed, person or burst');
	return {
		hours: env['SOAK_HOURS'] ? number('SOAK_HOURS', 0) : undefined,
		seed: number('SOAK_SEED', Math.floor(Math.random() * 2 ** 31) + 1),
		pace,
		isTour: env['SOAK_TOUR'] === '1',
		only: new RegExp(env['SOAK_ONLY'] ?? ''),
		logs: path.resolve(env['SOAK_LOGS'] ?? 'logs'),
		work: path.resolve(env['SOAK_WORK'] ?? 'work'),
		image: env['TERM_CODE_IMAGE'] ?? PROGRAM.join(' '),
	};
}

/** The local date and time, like in the names of the program's logs. */
const runName = (date: Date): string => {
	const local = new Date(date.getTime() - date.getTimezoneOffset() * MINUTE).toISOString();
	return local.slice(0, 'YYYY-MM-DDTHH:MM:SS'.length).replace('T', '_').replaceAll(':', '-');
};

/** Two tests started in the same second must not mix their results. */
function createRunFolder(logs: string): string {
	const name = runName(new Date());
	fs.mkdirSync(logs, { recursive: true });
	for (let attempt = 1; ; attempt++) {
		const folder = path.join(logs, attempt > 1 ? `${name}-${attempt}` : name);
		try {
			fs.mkdirSync(folder);
			return folder;
		} catch (error) {
			if (error.code !== 'EEXIST') {
				throw error;
			}
		}
	}
}

class Soak {
	private readonly random: Random;
	private readonly folder: string;
	private readonly journal: Journal;
	private readonly log: ProgramLog;
	private readonly fixture: Fixture;
	private readonly loadMeter = LoadMeter.open();
	private readonly end: number;
	private session: Session | undefined;
	private project: Project | undefined;
	private sessions = 0;
	private failuresInRow = 0;
	private paceEnd = 0;
	private pace: Pace = 'burst';
	isStopping = false;

	constructor(private readonly options: Options) {
		const { hours, logs, seed, work } = options;
		this.random = new Random(seed);
		this.end = hours === undefined ? Infinity : Date.now() + hours * 60 * MINUTE;
		this.folder = createRunFolder(logs);
		const limits = this.loadMeter?.limits;
		const [version = '', commit = ''] = execFileSync(PROGRAM[0]!, [...PROGRAM.slice(1), '--version'], { encoding: 'utf8' }).split('\n');
		const description = {
			...{ image: options.image, version, commit, platform: `${process.platform}-${process.arch}` },
			...{ hours: hours ?? 'until stopped', pace: options.pace, seed },
			cpus: limits?.cpus ?? `no limit, ${os.cpus().length} cores`,
		};
		this.journal = new Journal(this.folder, description, limits);
		this.log = new ProgramLog(path.join(this.folder, 'term-code'));
		fs.mkdirSync(work, { recursive: true });
		// The harness of the end-to-end tests expects such folders. The home folder of the program is `root`.
		const root = createNumberedFolder(work, 'soak-');
		this.fixture = { root, work: root, data: path.join(root, 'data'), file: name => path.join(root, name), remove: () => undefined };
		for (const name of ['.bashrc', '.bash_profile']) {
			fs.writeFileSync(path.join(root, name), PROMPT);
		}
	}

	async run(): Promise<boolean> {
		const metrics = setInterval(() => this.measure(), METRICS_MS),
			report = setInterval(() => this.journal.report(false), REPORT_MS);
		try {
			if (this.options.isTour) {
				await this.tour();
			} else {
				await this.live();
			}
		} finally {
			clearInterval(metrics);
			clearInterval(report);
			this.finish();
		}
		return this.failuresInRow < MAX_FAILURES_IN_ROW;
	}

	finish(): void {
		if (this.session?.isRunning) {
			this.session.kill('SIGTERM');
		}
		this.journal.event('tester finished');
		this.journal.report(true);
		console.log(`Report: ${path.join(this.folder, 'report.md')}`);
	}

	private canContinue(): boolean {
		return !this.isStopping && this.failuresInRow < MAX_FAILURES_IN_ROW && (this.options.isTour || Date.now() < this.end);
	}

	/** Random actions until the time is over. */
	private async live(): Promise<void> {
		const actions = ACTIONS.filter(({ name }) => this.options.only.test(name));
		while (this.canContinue()) {
			const end = Math.min(this.end, Date.now() + this.random.int(...SESSION_MINUTES) * MINUTE),
				count = this.random.int(...SESSION_ACTIONS);
			let isRunning = await this.startSession();
			for (let i = 0; isRunning && i < count && Date.now() < end && this.canContinue(); i++) {
				isRunning = await this.perform(this.random.pickWeighted(actions));
			}
			if (isRunning) {
				await this.perform(this.random.pickWeighted(ENDINGS));
			}
		}
	}

	/** Every action once: a quick check of the tester and of the main features. */
	private async tour(): Promise<void> {
		for (const action of [...ACTIONS, ...ENDINGS].filter(({ name }) => this.options.only.test(name))) {
			if (!this.canContinue() || (!this.session?.isRunning && !(await this.startSession()))) {
				return;
			}
			await this.perform(action);
		}
	}

	private async startSession(): Promise<boolean> {
		const isNewProject = !this.project || this.sessions % SESSIONS_PER_PROJECT === 0;
		this.sessions++;
		if (isNewProject) {
			this.project?.remove();
			this.project = new Project(this.fixture.root, `projekt-${this.sessions}`, this.random);
		}
		const project = this.project!;
		this.session = new Session(this.fixture, project, this.random, this.log.folder);
		this.journal.event('session started', { session: this.sessions, project: project.name });
		const start: Action = { name: 'start the program', weight: 0, run: session => session.started() };
		return (await this.perform(start)) && (!isNewProject || (await this.perform(TRUST)));
	}

	/** Returns `false` when the program does not work any more or after a failure, because the next actions would only repeat it. */
	private async perform(action: Action): Promise<boolean> {
		const session = this.session!,
			{ user } = session,
			start = performance.now();
		user.pace = this.currentPace();
		user.slowestMs = 0;
		let error: Error | undefined;
		try {
			await user.think();
			if (action.weight) {
				await session.calmDown();
			}
			await action.run(session);
			check(session.isRunning || action.endsSession === true, `The program ended by itself with code ${session.exitCode}`);
		} catch (reason) {
			error = reason instanceof Error ? reason : new Error(String(reason));
		}
		const { entries, lines } = this.readLog(action);
		if (!error && !entries) {
			error = new Error('The program wrote nothing about this action in its log');
		}
		this.failuresInRow = error ? this.failuresInRow + 1 : 0;
		this.journal.action({
			...{ action: action.name, session: this.sessions, pace: user.pace, result: error ? 'failed' : 'ok' },
			...{ ms: Math.round(performance.now() - start), slowestMs: user.slowestMs, logEntries: lines },
			...(error && { error: error.message.split('\n')[0]!, details: this.journal.details(action.name, this.describe(session, error)) }),
		});
		if (error) {
			console.log(`FAILED ${action.name}: ${error.message.split('\n')[0]}`);
			await this.abandon(session);
		}
		return !error && !action.endsSession;
	}

	/** After a failure the state is not known, so the next session starts with a new project. */
	private async abandon(session: Session): Promise<void> {
		if (session.isRunning) {
			session.kill('SIGKILL');
			await session.exited().catch(() => undefined);
		}
		this.project?.remove();
		this.project = undefined;
	}

	/** Collects what the program wrote to its log and picks out errors that no action explains. */
	private readLog({ name, expects }: Action): { readonly entries: number; readonly lines: number } {
		const lines = this.log.take();
		for (const line of lines) {
			if (/^\S+ \[(warn|error)\] /.test(line) && !ORDINARY_WARNING.test(line) && !expects?.test(line)) {
				this.journal.suspicion(name, line);
			}
		}
		return { entries: lines.filter(line => /^\S+ \[info\] /.test(line)).length, lines: lines.length };
	}

	private currentPace(): Pace {
		const { pace } = this.options;
		if (pace !== 'mixed') {
			return pace;
		}
		if (Date.now() >= this.paceEnd) {
			this.pace = this.pace === 'person' ? 'burst' : 'person';
			const [min, max] = this.pace === 'person' ? PERSON_MINUTES : BURST_MINUTES,
				minutes = this.random.int(min, max);
			this.paceEnd = Date.now() + minutes * MINUTE;
			this.journal.event('pace', { pace: this.pace, minutes });
		}
		return this.pace;
	}

	private measure(): void {
		const { session } = this;
		if (session?.isRunning) {
			const { server, clientMB, serverMB, processes, openFiles } = measure(session.pid),
				load = this.loadMeter?.take(session.pid, server);
			this.journal.measure({
				...{ session: this.sessions, uptimeMinutes: Math.round((Date.now() - session.startedAt) / MINUTE), pace: session.user.pace },
				...{ clientMB, serverMB, processes, openFiles, logsMB: this.log.sizeMB },
				...(load && { load }),
			});
		}
	}

	private describe(session: Session, error: Error): string {
		const attempt = (name: string, read: () => string): string => {
			try {
				return `== ${name}\n${read()}`;
			} catch (reason) {
				return `== ${name}\n${reason.message}`;
			}
		};
		return [
			attempt('Error', () => error.stack ?? error.message),
			attempt('Program', () => session.describe()),
			attempt('Settings', () => JSON.stringify(session.settings, null, 2)),
			attempt('Repository', () => session.project.describe()),
			attempt('The last entries in the logs of the program', () => this.log.tail),
		].join('\n\n');
	}
}

const soak = new Soak(readOptions(process.env));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		// `docker compose stop` gives only a few seconds, so the report cannot wait for the end of the action.
		soak.isStopping = true;
		soak.finish();
		process.exit(0);
	});
}
process.exit((await soak.run()) ? 0 : 1);
