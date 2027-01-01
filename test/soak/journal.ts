/** What the tester did and what it noticed. One JSON object per line, so that the files can be searched during and after the run. */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface ActionEntry {
	readonly action: string;
	readonly session: number;
	readonly pace: string;
	readonly result: 'ok' | 'failed';
	readonly ms: number;
	/** The longest time from the last key to the expected screen, without the pauses of the "person". */
	readonly slowestMs: number;
	/** How many entries the program added to its logs. */
	readonly logEntries: number;
	readonly error?: string;
	/** The file with the screen and the state of the repository. */
	readonly details?: string;
}

export interface MetricsEntry {
	readonly session: number;
	/** Since the start of the program. */
	readonly uptimeMinutes: number;
	readonly clientMB: number;
	readonly serverMB: number;
	readonly processes: number;
	readonly openFiles: number;
	readonly logsMB: number;
}

interface Totals {
	count: number;
	failed: number;
	slowest: number[];
}

/** An error or a warning in the log of the program that no action expected. */
interface Suspicion {
	readonly message: string;
	readonly action: string;
	count: number;
}

/** How many different messages the report lists. */
const MAX_SUSPICIONS = 200;
const time = (): string => new Date().toISOString();

export class Journal {
	readonly started = new Date();
	private readonly totals = new Map<string, Totals>();
	private readonly failures: (ActionEntry & { readonly time: string })[] = [];
	private readonly suspicions = new Map<string, Suspicion>();
	private readonly metrics: MetricsEntry[] = [];
	private readonly events: string[] = [];

	constructor(
		private readonly folder: string,
		private readonly description: Readonly<Record<string, string | number>>,
	) {
		fs.mkdirSync(path.join(folder, 'failures'), { recursive: true });
		this.event('tester started', description);
	}

	action(entry: ActionEntry): void {
		this.append('actions.jsonl', entry);
		const totals = this.totals.get(entry.action) ?? { count: 0, failed: 0, slowest: [] };
		this.totals.set(entry.action, totals);
		totals.count++;
		totals.slowest.push(entry.slowestMs);
		if (entry.result === 'failed') {
			totals.failed++;
			this.failures.push({ time: time(), ...entry });
		}
	}

	/** Something about the run itself: a new session, a new project, the end. */
	event(name: string, details: object = {}): void {
		this.append('actions.jsonl', { event: name, ...details });
		this.events.push(`${time()} ${name} ${JSON.stringify(details)}`);
		console.log(`${time()} ${name} ${JSON.stringify(details)}`);
	}

	/** Saves the state at the time of a failure and returns the name of the file. */
	details(action: string, content: string): string {
		const name = path.join('failures', `${time().replace(/[:.]/g, '-')}-${action.replace(/\W+/g, '-')}.txt`);
		fs.writeFileSync(path.join(this.folder, name), content);
		return name;
	}

	suspicion(action: string, message: string): void {
		// Numbers, times and names of files differ every time, and the problem is the same.
		const key = message.replace(/^\S+ /, '').replace(/"[^"]*[/\d][^"]*"|\d+/g, '#'),
			known = this.suspicions.get(key);
		if (known) {
			known.count++;
		} else if (this.suspicions.size < MAX_SUSPICIONS) {
			this.suspicions.set(key, { message, action, count: 1 });
		}
	}

	measure(entry: MetricsEntry): void {
		this.append('metrics.jsonl', entry);
		this.metrics.push(entry);
	}

	/** Written many times during the run, so that a sudden end does not take it away. */
	report(isFinished: boolean): void {
		const all = [...this.totals.values()],
			count = all.reduce((sum, totals) => sum + totals.count, 0),
			hours = (Date.now() - this.started.getTime()) / 3_600_000;
		const lines = [
			'# Soak test of term-code',
			'',
			`${isFinished ? 'Finished' : '**Still running**'}, ${hours.toFixed(1)} h, ${count} actions, **${this.failures.length} failed**, ` +
				`${this.suspicions.size} kinds of unexpected errors and warnings in the logs of the program.`,
			'',
			...Object.entries(this.description).map(([name, value]) => `- ${name}: \`${value}\``),
			'',
			'## Failed actions',
			'',
			...table(
				['Time (UTC)', 'Action', 'Pace', 'Error', 'Details'],
				this.failures.map(({ time: at, action, pace, error = '', details = '' }) => [at, action, pace, error.split('\n')[0]!, details]),
			),
			'',
			'## Unexpected errors and warnings of the program',
			'',
			...table(
				['Times', 'First during', 'Entry'],
				[...this.suspicions.values()]
					.sort((a, b) => b.count - a.count)
					.map(({ count: times, action, message }) => [times, action, `\`${message.replaceAll('`', "'").slice(0, 300)}\``]),
			),
			'',
			'## Memory and processes',
			'',
			'Hourly averages. Growth from hour to hour within one session points to a leak.',
			'',
			...table(['Hour', 'Client MB', 'Server MB', 'Processes', 'Open files', 'Logs MB'], this.hourly()),
			'',
			'## Actions',
			'',
			'The times are from the last key to the expected screen, in milliseconds.',
			'',
			...table(
				['Action', 'Times', 'Failed', 'Median', '95%', 'Longest'],
				[...this.totals]
					.sort(([a], [b]) => a.localeCompare(b))
					.map(([name, { count: times, failed, slowest }]) => {
						const sorted = slowest.toSorted((a, b) => a - b),
							at = (share: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!;
						return [name, times, failed, at(0.5), at(0.95), at(1)];
					}),
			),
			'',
			'## Course of the run',
			'',
			...this.events.map(event => `- ${event}`),
			'',
		];
		const file = path.join(this.folder, 'report.md');
		fs.writeFileSync(`${file}.new`, lines.join('\n'));
		fs.renameSync(`${file}.new`, file);
	}

	private hourly(): (string | number)[][] {
		const size = 60,
			rows: (string | number)[][] = [];
		for (let first = 0; first < this.metrics.length; first += size) {
			const part = this.metrics.slice(first, first + size),
				average = (key: keyof MetricsEntry): number => Math.round(part.reduce((sum, entry) => sum + entry[key], 0) / part.length);
			rows.push([
				first / size + 1,
				average('clientMB'),
				average('serverMB'),
				average('processes'),
				average('openFiles'),
				average('logsMB'),
			]);
		}
		return rows;
	}

	private append(file: string, entry: object): void {
		fs.appendFileSync(path.join(this.folder, file), `${JSON.stringify({ time: time(), ...entry })}\n`);
	}
}

function table(header: readonly string[], rows: readonly (readonly (string | number)[])[]): string[] {
	const line = (cells: readonly (string | number)[]): string => `| ${cells.map(cell => String(cell).replaceAll('|', '\\|')).join(' | ')} |`;
	return rows.length ? [line(header), `|${'---|'.repeat(header.length)}`, ...rows.map(line)] : ['None.'];
}
