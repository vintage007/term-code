// Zmiana rozmiaru, przytrzymany klawisz i trudne znaki, lokalnie.
import { cells, FILES, KEY, launch, VARIANTS } from './bench.mjs';

// Mniej niż 1024 bajty, żeby system nie podzielił serii; podział sprawdza osobny test.
const BURST = 300;

const start = async (v, size) => {
	const s = launch(process.execPath, [`out/${v}.mjs`, ...FILES], { ...size, env: { COLORTERM: 'truecolor' } });
	await s.until(s.status('Ln 1, Col 1'), 'pierwsza klatka');
	await s.quiet(60);
	return s;
};
const same = (a, b) => cells(a).map(c => c.join()).join('|') === cells(b).map(c => c.join()).join('|');

async function run(v) {
	const s = await start(v, { cols: 120, rows: 40 }), fresh = await start(v, { cols: 80, rows: 24 });
	s.child.resize(80, 24); s.term.resize(80, 24);
	await new Promise(r => setTimeout(r, 250)); await s.quiet(100);
	const resized = same(s, fresh);

	const split = await start(v, { cols: 80, rows: 24 });
	split.child.write('\x1b'); await new Promise(r => setTimeout(r, 10)); split.child.write('[B');
	await new Promise(r => setTimeout(r, 150)); await split.quiet(60);
	const splitKey = split.status('Ln 2, Col 1 ')() && split.row(0).includes('textModel.ts ×');
	split.child.kill();

	const before = fresh.bytes, t = performance.now();
	fresh.child.write(KEY.down.repeat(BURST));
	const burst = Math.round(await fresh.until(fresh.status(`Ln ${BURST + 1}, `), 'seria klawiszy') - t);
	await fresh.quiet(60);
	const burstBytes = fresh.bytes - before;

	s.child.write(KEY.nextTab);
	await s.until(() => s.row(1).includes('znaki.ts'), 'druga karta');
	await s.quiet(60);
	const lines = s.screen().slice(0, 23);
	s.child.kill(); fresh.child.kill();
	return { v, resized, splitKey, burst, burstBytes, border: lines.filter(l => [...l].length > 33 && !/[^\x00-\u2fff]/.test(l.slice(0, 33)) && l[33] !== '│').length, lines };
}

const results = await Promise.allSettled(VARIANTS.map(run));
for (const [i, r] of results.entries()) {
	if (r.status === 'rejected') { console.log(VARIANTS[i], 'BŁĄD', String(r.reason).slice(0, 900)); continue; }
	const x = r.value;
	console.log(`${x.v.padEnd(4)} po zmianie rozmiaru jak świeży start: ${x.resized} | rozcięty klawisz poprawnie: ${x.splitKey} | ${BURST} klawiszy naraz: ${x.burst} ms, ${x.burstBytes} B | wiersze z przesuniętą ramką: ${x.border}`);
}
for (const r of results) { console.log(`-- ${r.value?.v}\n` + r.value?.lines.slice(2, 10).join('\n')); }
process.exit(0);
