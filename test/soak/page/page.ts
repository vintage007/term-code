/** The script of `load.html`: what the container and the program used during the test. It runs in a browser. */
import type { LoadSample, PageData } from '../loadPage.js';
import { average, defineCharts, highest, sum, type Samples } from './charts.js';
import { byId, clock, duration, element, format } from './dom.js';
import { Plot, type Burst, type Point } from './plot.js';

declare const DATA: PageData;

/** More points would only make a thick, unreadable line. This is also an hour of single measurements. */
const MAX_POINTS = 360;
const HOUR_MS = 3_600_000;
const STARTED_MS = Date.parse(DATA.started);
const CHARTS = defineCharts(DATA.limits);

const endMs = (sample: LoadSample): number => Date.parse(sample.time);
const startMs = (sample: LoadSample): number => endMs(sample) - sample.load.seconds * 1000;
const hourOf = (sample: LoadSample): number => Math.floor((endMs(sample) - STARTED_MS) / HOUR_MS) + 1;

function toPoints(samples: Samples): Point[] {
	const size = Math.ceil(samples.length / MAX_POINTS),
		parts: LoadSample[][] = [];
	for (const sample of samples) {
		const last = parts.at(-1);
		// A point never joins two sessions, because the lines of the program break between them.
		if (last && last.length < size && last[0]!.session === sample.session) {
			last.push(sample);
		} else {
			parts.push([sample]);
		}
	}
	return parts.map(part => ({ samples: part, fromMs: startMs(part[0]!), toMs: endMs(part.at(-1)!) }));
}

function toBursts(samples: Samples): Burst[] {
	const bursts: { fromMs: number; toMs: number }[] = [];
	for (const [index, sample] of samples.entries()) {
		if (sample.pace !== 'burst') {
			continue;
		}
		if (samples[index - 1]?.pace === 'burst') {
			bursts.at(-1)!.toMs = endMs(sample);
		} else {
			bursts.push({ fromMs: startMs(sample), toMs: endMs(sample) });
		}
	}
	return bursts;
}

function showTiles(samples: Samples): void {
	const { cpus, memoryMB } = DATA.limits,
		tile = (name: string, value: string, note: string): HTMLElement =>
			element('div', 'tile', name, element('strong', '', value), element('p', '', note)),
		total = (key: 'diskWriteMB' | 'diskReadMB' | 'networkInMB' | 'networkOutMB'): string =>
			`${format(sum(samples, ({ load }) => load[key]))} MB`,
		cpu = ({ load }: LoadSample): number => load.cpuPercent,
		memory = ({ load }: LoadSample): number => load.memoryMB;
	byId('tiles').replaceChildren(
		tile(
			'Processor, average',
			`${format(average(cpu)(samples))}%`,
			`Highest ${format(highest(samples, cpu))}%, ${cpus ? `limit ${format(cpus * 100)}%` : 'no limit'}`,
		),
		tile(
			'Memory, average',
			`${format(average(memory)(samples))} MB`,
			`Highest ${format(highest(samples, memory))} MB, ${memoryMB ? `limit ${format(memoryMB)} MB` : 'no limit'}`,
		),
		tile('Written to disk', total('diskWriteMB'), `Read ${total('diskReadMB')}`),
		tile('Network, received', total('networkInMB'), `Sent ${total('networkOutMB')}`),
		tile(
			'Actions',
			format(sum(samples, ({ actions }) => actions)),
			`Longest wait ${format(highest(samples, ({ slowestMs }) => slowestMs))} ms`,
		),
	);
}

function showTable(points: readonly Point[]): void {
	const columns = CHARTS.flatMap(({ title, unit: chartUnit, series }) =>
			series.map(({ name, unit = chartUnit, value }) => ({ header: `${title}: ${name}${unit && `, ${unit}`}`, value })),
		),
		row = (cell: 'th' | 'td', texts: readonly string[]): HTMLElement => element('tr', '', ...texts.map(text => element(cell, '', text)));
	byId('table').replaceChildren(
		row('th', ['Time', 'From the start', 'Session', 'Pace', ...columns.map(({ header }) => header)]),
		...points.map(({ samples, toMs }) => {
			const { session, pace } = samples.at(-1)!;
			return row('td', [
				clock(toMs),
				duration(toMs - STARTED_MS),
				String(session),
				pace,
				...columns.map(({ value }) => format(value(samples))),
			]);
		}),
	);
}

let plots: readonly Plot[] = [];

/** Everything on the page shows the same range. */
function show(samples: Samples): void {
	const points = toPoints(samples),
		data = { startedMs: STARTED_MS, points, bursts: toBursts(samples) };
	const secondsOfSample = sum(samples, ({ load }) => load.seconds) / samples.length;
	byId('resolution').textContent =
		`One point: ${format(Math.round(points[0]!.samples.length * secondsOfSample))} s. Time: hours and minutes from the start`;
	showTiles(samples);
	plots = CHARTS.map(chart => new Plot(chart, data, index => plots.forEach(plot => plot.showCursor(index))));
	byId('charts').replaceChildren(...plots.map(({ card }) => card));
	plots.forEach(plot => plot.draw());
	showTable(points);
}

function start(): void {
	const range = byId('range') as HTMLSelectElement,
		hours = Map.groupBy(DATA.samples, hourOf);
	byId('description').textContent = Object.entries({ started: new Date(STARTED_MS).toLocaleString('en-GB'), ...DATA.description })
		.map(([name, value]) => `${name}: ${value}`)
		.join(' · ');
	range.append(
		new Option('Whole test', ''),
		...(hours.size > 1 ? [...hours.keys()].map(hour => new Option(`Hour ${hour}`, String(hour))) : []),
	);
	range.addEventListener('change', () => show(hours.get(Number(range.value)) ?? DATA.samples));
	window.addEventListener('resize', () => plots.forEach(plot => plot.draw()));
	show(DATA.samples);
}

start();
