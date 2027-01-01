import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, test } from 'node:test';
import { LoadMeter } from '../soak/load.js';

const CLIENT = 10,
	SERVER = 20;
const MB = 2 ** 20;
let root: string;

beforeEach(() => {
	root = fs.mkdtempSync(path.join(os.tmpdir(), 'term-code-load-'));
});
afterEach(() => fs.rmSync(root, { recursive: true }));

function write(name: string, content: string): void {
	const file = path.join(root, name);
	fs.mkdirSync(path.dirname(file), { recursive: true });
	fs.writeFileSync(file, `${content}\n`);
}

/** The files of the kernel after the container has used this much. */
function use({ cpuSeconds = 0, clientSeconds = 0, serverSeconds = 0, writtenMB = 0, receivedMB = 0, cpuMax = 'max 100000' }): void {
	const stat = (pid: number, seconds: number): void =>
		write(`proc/${pid}/stat`, `${pid} (node (x) y) S 1 1 1 0 -1 4194304 66 0 0 0 ${seconds * 60} ${seconds * 40} 7 7 20 0 1 0 122`);
	write('sys/fs/cgroup/cpu.stat', `usage_usec ${cpuSeconds * 1_000_000}\nuser_usec 1\nsystem_usec 1`);
	write('sys/fs/cgroup/cpu.max', cpuMax);
	write('sys/fs/cgroup/memory.current', String(300 * MB));
	write('sys/fs/cgroup/memory.max', String(2048 * MB));
	write('sys/fs/cgroup/memory.stat', `anon 1\nfile 1\ninactive_file ${100 * MB}\nactive_file 1`);
	// Two disks: both count.
	write(
		'sys/fs/cgroup/io.stat',
		`254:0 rbytes=${MB} wbytes=${writtenMB * MB} rios=3 wios=4\n8:0 rbytes=0 wbytes=${writtenMB * MB} rios=0 wios=0`,
	);
	write(
		'proc/net/dev',
		`Inter-|   Receive  |  Transmit\n face |bytes packets|bytes packets\n    lo: ${99 * MB} 1 0 0 0 0 0 0 ${99 * MB} 1 0 0 0 0 0 0\n` +
			`  eth0: ${receivedMB * MB} 1 0 0 0 0 0 0 ${2 * receivedMB * MB} 1 0 0 0 0 0 0`,
	);
	stat(CLIENT, clientSeconds);
	stat(SERVER, serverSeconds);
}

test('the load is what the container has used since the previous measurement', () => {
	use({ cpuSeconds: 100, writtenMB: 50 });
	const meter = LoadMeter.open(root, 0)!;
	use({ cpuSeconds: 115, clientSeconds: 5, serverSeconds: 2, writtenMB: 60, receivedMB: 1 });
	const { testerCpuPercent, ...first } = meter.take(CLIENT, SERVER, 10_000);
	assert.ok(testerCpuPercent >= 0);
	assert.deepEqual(first, {
		...{ seconds: 10, cpuPercent: 150, clientCpuPercent: 50, serverCpuPercent: 20, memoryMB: 200 },
		...{ diskReadMB: 0, diskWriteMB: 20, networkInMB: 1, networkOutMB: 2 },
	});
	use({ cpuSeconds: 116, clientSeconds: 5.5, serverSeconds: 2, writtenMB: 60, receivedMB: 1 });
	const second = meter.take(CLIENT, SERVER, 20_000);
	assert.deepEqual([second.cpuPercent, second.clientCpuPercent, second.serverCpuPercent, second.diskWriteMB], [10, 5, 0, 0]);
});

test('a process that has just ended does not stop the measurement', () => {
	use({});
	const meter = LoadMeter.open(root, 0)!;
	fs.rmSync(path.join(root, `proc/${CLIENT}`), { recursive: true });
	assert.equal(meter.take(CLIENT, undefined, 10_000).clientCpuPercent, 0);
});

test('the limits of the container', () => {
	use({ cpuMax: '150000 100000' });
	assert.deepEqual(LoadMeter.open(root)!.limits, { cpus: 1.5, memoryMB: 2048 });
	use({});
	assert.deepEqual(LoadMeter.open(root)!.limits, { cpus: undefined, memoryMB: 2048 });
});

test('there is nothing to measure outside a container', () => {
	assert.equal(LoadMeter.open(root), undefined);
});
