// A burst longer than the terminal's input buffer (1024 bytes on macOS), so the system splits it in the middle of a key code.
import { FILES, KEY, launch, VARIANTS } from './bench.mjs';

const COUNT = 500, REPEATS = 4;
async function once(v) {
	const s = launch(process.execPath, [`out/${v}.mjs`, ...FILES], { cols: 80, rows: 24, env: { COLORTERM: 'truecolor' } });
	await s.until(s.status('Ln 1, Col 1'), 'first frame');
	await s.quiet(60);
	s.child.write(KEY.down.repeat(COUNT));
	await new Promise(r => setTimeout(r, 900)); await s.quiet(100);
	const ok = s.status(`Ln ${COUNT + 1}, Col 1 `)() && s.row(0).includes('textModel.ts ×');
	const status = s.row(23).match(/Ln \d+, Col \d+/)?.[0];
	s.child.kill();
	return ok ? 'ok' : `wrong (${status})`;
}
await Promise.all(VARIANTS.map(async v => { const r = []; for (let i = 0; i < REPEATS; i++) { r.push(await once(v)); } console.log(v.padEnd(4), r.join(', ')); }));
process.exit(0);
