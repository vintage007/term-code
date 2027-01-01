/**
 * What the container uses, counted like in `docker stats` and Docker Desktop, and how much of the processor the program itself takes. The
 * numbers come from the kernel (cgroup v2), so nothing outside the container is needed.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

const CGROUP = 'sys/fs/cgroup';
const BYTES_IN_MB = 2 ** 20;
const MICROSECONDS = 1_000_000;
/** The unit of processor time in `/proc/<pid>/stat`. It is the same on every system that the program supports. */
const TICKS_PER_SECOND = 100;
/** The positions of `utime` and `stime` in `/proc/<pid>/stat`, counted from the field behind the name of the program. */
const USER_TICKS = 11,
	SYSTEM_TICKS = 12;
/** The positions of the received and sent bytes in `/proc/net/dev`, counted from the field behind the name of the interface. */
const RECEIVED_BYTES = 0,
	SENT_BYTES = 8;

/** The use of the container since the previous measurement. Percent of the processor: 100 is one whole core. */
export interface Load {
	/** The time since the previous measurement. */
	readonly seconds: number;
	readonly cpuPercent: number;
	readonly clientCpuPercent: number;
	readonly serverCpuPercent: number;
	/** The tester works in the same container. The rest are programs such as Git, ripgrep and the shell. */
	readonly testerCpuPercent: number;
	/** At the moment of the measurement, without the files that the kernel can drop from memory at any time. */
	readonly memoryMB: number;
	readonly diskReadMB: number;
	readonly diskWriteMB: number;
	readonly networkInMB: number;
	readonly networkOutMB: number;
}

/** `undefined` means no limit. */
export interface Limits {
	readonly cpus: number | undefined;
	readonly memoryMB: number | undefined;
}

/** Everything that only grows. */
interface Counters {
	readonly atMs: number;
	readonly cpuSeconds: number;
	readonly testerCpuSeconds: number;
	/** Processor time by process. */
	readonly processes: ReadonlyMap<number, number>;
	readonly diskReadBytes: number;
	readonly diskWriteBytes: number;
	readonly networkInBytes: number;
	readonly networkOutBytes: number;
}

/** A person writes to the disk only a few kilobytes at a time. */
const round = (value: number): number => Math.round(value * 1000) / 1000;
const sum = (values: readonly number[]): number => values.reduce((total, value) => total + value, 0);

export class LoadMeter {
	private previous: Counters;

	/** Returns `undefined` outside a container and on a system with the old cgroup v1. */
	static open(root = '/', nowMs = performance.now()): LoadMeter | undefined {
		// The main group of a whole computer does not have this file.
		return fs.existsSync(path.join(root, CGROUP, 'memory.current')) ? new LoadMeter(root, nowMs) : undefined;
	}

	private constructor(
		private readonly root: string,
		nowMs: number,
	) {
		this.previous = this.count([], nowMs);
	}

	get limits(): Limits {
		const [quota, period] = this.read(CGROUP, 'cpu.max').split(' '),
			memory = this.read(CGROUP, 'memory.max');
		return {
			cpus: quota === 'max' ? undefined : Number(quota) / Number(period),
			memoryMB: memory === 'max' ? undefined : Math.round(Number(memory) / BYTES_IN_MB),
		};
	}

	/** The use since the previous call. */
	take(client: number, server: number | undefined, nowMs = performance.now()): Load {
		const before = this.previous,
			now = this.count(server === undefined ? [client] : [client, server], nowMs),
			seconds = (now.atMs - before.atMs) / 1000,
			percent = (cpuSeconds: number): number => round((cpuSeconds / seconds) * 100),
			// A process that was not there before has used all its time since then.
			ofProcess = (pid = 0): number => percent((now.processes.get(pid) ?? 0) - (before.processes.get(pid) ?? 0)),
			megabytes = (key: 'diskReadBytes' | 'diskWriteBytes' | 'networkInBytes' | 'networkOutBytes'): number =>
				round((now[key] - before[key]) / BYTES_IN_MB);
		this.previous = now;
		return {
			seconds: round(seconds),
			cpuPercent: percent(now.cpuSeconds - before.cpuSeconds),
			clientCpuPercent: ofProcess(client),
			serverCpuPercent: ofProcess(server),
			testerCpuPercent: percent(now.testerCpuSeconds - before.testerCpuSeconds),
			memoryMB: this.memoryMB(),
			diskReadMB: megabytes('diskReadBytes'),
			diskWriteMB: megabytes('diskWriteBytes'),
			networkInMB: megabytes('networkInBytes'),
			networkOutMB: megabytes('networkOutBytes'),
		};
	}

	private count(processes: readonly number[], atMs: number): Counters {
		const tester = process.cpuUsage(),
			// A line for each device: `254:0 rbytes=5058560 wbytes=0 rios=374 …`.
			disk = this.read(CGROUP, 'io.stat'),
			disks = (key: string): number => sum([...disk.matchAll(new RegExp(`\\b${key}=(\\d+)`, 'g'))].map(([, bytes]) => Number(bytes))),
			// Two lines of headers, then `  eth0: 1234 …`. `lo` is the traffic inside the container; Docker does not count it either.
			interfaces = this.read('proc/net/dev')
				.split('\n')
				.slice(2)
				.map(line => line.split(':'))
				.filter(([name = '']) => name.trim() !== 'lo')
				.map(([, values = '']) => values.trim().split(/\s+/).map(Number));
		return {
			atMs,
			cpuSeconds: this.value('cpu.stat', 'usage_usec') / MICROSECONDS,
			testerCpuSeconds: (tester.user + tester.system) / MICROSECONDS,
			processes: new Map(processes.map(pid => [pid, this.cpuSeconds(pid)])),
			diskReadBytes: disks('rbytes'),
			diskWriteBytes: disks('wbytes'),
			networkInBytes: sum(interfaces.map(values => values[RECEIVED_BYTES] ?? 0)),
			networkOutBytes: sum(interfaces.map(values => values[SENT_BYTES] ?? 0)),
		};
	}

	private cpuSeconds(pid: number): number {
		try {
			const stat = this.read('proc', String(pid), 'stat'),
				// The name of the program is in parentheses and may contain spaces.
				fields = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
			return (Number(fields[USER_TICKS]) + Number(fields[SYSTEM_TICKS])) / TICKS_PER_SECOND;
		} catch {
			// The process has ended in the meantime.
			return 0;
		}
	}

	private memoryMB(): number {
		return Math.round((Number(this.read(CGROUP, 'memory.current')) - this.value('memory.stat', 'inactive_file')) / BYTES_IN_MB);
	}

	/** From a file with lines such as `usage_usec 14632`. */
	private value(file: string, key: string): number {
		return Number(new RegExp(`^${key} (\\d+)$`, 'm').exec(this.read(CGROUP, file))?.[1] ?? 0);
	}

	private read(...names: readonly string[]): string {
		return fs.readFileSync(path.join(this.root, ...names), 'utf8').trim();
	}
}
