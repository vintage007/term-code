/** Memory and open files of the program and everything that it started. In the image there is no `ps`, and on a Mac no `/proc`. */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';

interface Process {
	readonly pid: number;
	readonly parent: number;
	readonly memoryMB: number;
	readonly command: string;
}

const KB_IN_MB = 1024;

function list(): Process[] {
	if (!fs.existsSync('/proc/self')) {
		return execFileSync('ps', ['-axo', 'pid=,ppid=,rss=,args='], { encoding: 'utf8' })
			.split('\n')
			.map(line => /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/.exec(line))
			.filter(match => match !== null)
			.map(([, pid, parent, memory, command = '']) => ({
				pid: Number(pid),
				parent: Number(parent),
				memoryMB: Number(memory) / KB_IN_MB,
				command,
			}));
	}
	return fs
		.readdirSync('/proc')
		.filter(name => /^\d+$/.test(name))
		.flatMap(name => {
			try {
				const status = fs.readFileSync(`/proc/${name}/status`, 'utf8'),
					field = (key: string): number => Number(new RegExp(`^${key}:\\s+(\\d+)`, 'm').exec(status)?.[1] ?? 0),
					command = fs.readFileSync(`/proc/${name}/cmdline`, 'utf8').replaceAll('\0', ' ');
				return [{ pid: Number(name), parent: field('PPid'), memoryMB: field('VmRSS') / KB_IN_MB, command }];
			} catch {
				// The process has ended in the meantime.
				return [];
			}
		});
}

const openFiles = (pid: number): number => {
	try {
		return fs.readdirSync(`/proc/${pid}/fd`).length;
	} catch {
		return 0;
	}
};

export function measure(client: number): {
	readonly server: number | undefined;
	readonly clientMB: number;
	readonly serverMB: number;
	readonly processes: number;
	readonly openFiles: number;
} {
	const all = list(),
		family = all.filter(({ pid }) => pid === client);
	// Without recursion: a child is always added behind its parent.
	for (const { pid } of family) {
		family.push(...all.filter(({ parent }) => parent === pid));
	}
	const server = family.find(({ parent, command }) => parent === client && command.includes('server.mjs'));
	return {
		server: server?.pid,
		clientMB: Math.round(family[0]?.memoryMB ?? 0),
		serverMB: Math.round(server?.memoryMB ?? 0),
		processes: family.length,
		openFiles: openFiles(client) + (server ? openFiles(server.pid) : 0),
	};
}
