// The same programs over real SSH, without tmux and in tmux. Arguments: port, key file, known_hosts file.
import { cells, FILES, KEY, launch, phase, VARIANTS } from './bench.mjs';

const [port, key, hosts] = process.argv.slice(2);
const ssh = remote => ['-tt', '-F', '/dev/null', '-i', key, '-p', port, '-o', `UserKnownHostsFile=${hosts}`, '-o', 'StrictHostKeyChecking=accept-new', '-o', 'IdentitiesOnly=yes', '-o', 'LogLevel=ERROR', 'tester@127.0.0.1', remote];
const ROWS = 40, COLS = 120;

async function run(v, tmux) {
	const program = `cd /app && exec /opt/node/bin/node out/${v}.mjs ${FILES.join(' ')}`;
	const remote = tmux ? `export LANG=C.UTF-8; exec tmux -u -L ${v} new-session -s ${v} "${program}"` : `export LANG=C.UTF-8; ${program}`;
	const s = launch('/usr/bin/ssh', ssh(remote), { cols: COLS, rows: ROWS });
	const visible = ROWS - (tmux ? 1 : 0) - 3; // tmux takes the last line for its own bar
	await s.until(s.status('Ln 1, Col 1'), 'first frame');
	await s.quiet(200);
	const first = cells(s).slice(0, (visible + 3) * COLS);
	const move = await phase(s, 15, () => KEY.down, i => `Ln ${i + 2}, Col 1 `);
	const type = await phase(s, 15, i => 'abc'[i % 3], i => `Col ${i + 2} `);
	const page = await phase(s, 8, () => KEY.pageDown, i => `Ln ${16 + (i + 1) * visible}, `);
	s.child.write(KEY.nextTab);
	await s.until(() => s.row(1).includes('znaki.ts'), 'second tab');
	await s.quiet(200);
	const unicode = s.screen().slice(0, 12);
	return { s, v, tmux, first, move, type, page, unicode };
}

const p = x => `${x.median}/${x.p95} ms, ${x.bytes} B`;
for (const tmux of [false, true]) {
	console.log(`\n## SSH${tmux ? ' + tmux' : ''}`);
	const settled = await Promise.allSettled(VARIANTS.map(v => run(v, tmux)));
	settled.forEach((r, i) => {
		if (r.status === 'rejected') { console.log(VARIANTS[i], 'ERROR', String(r.reason).slice(0, 1200)); return; }
		const own = settled[0].value ?? r.value, x = r.value;
		const text = x.first.filter((c, n) => c[0] !== own.first[n][0]).length;
		console.log(`${x.v.padEnd(4)} cursor ${p(x.move)} | typing ${p(x.type)} | page ${p(x.page)} | characters different from own: ${text} | tab with special characters same as own: ${x.unicode.join() === own.unicode.join()}`);
	});
	for (const r of settled) { if (r.value) { console.log(`-- ${r.value.v}\n` + r.value.unicode.slice(2, 10).map(l => l.slice(33, 95)).join('\n')); } }
	// A dropped connection: we kill the SSH client without a goodbye.
	for (const r of settled) { if (r.value) { process.kill(r.value.s.child.pid, 'SIGKILL'); } }
}
process.exit(0);
