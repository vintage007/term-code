/** What the page shows: the charts, their lines and how to count them from the measurements. */
import type { Limits } from '../load.js';
import type { LoadSample } from '../loadPage.js';

/** Measurements that are drawn as one point. */
export type Samples = readonly LoadSample[];
type Value = (sample: LoadSample) => number;

export interface Series {
	readonly name: string;
	/** Without a color only the tooltip and the table show it. */
	readonly color?: string;
	/** When it is different from the unit of the chart. */
	readonly unit?: string;
	readonly value: (samples: Samples) => number;
	/** The line breaks where the program was started again. */
	readonly isProgram?: boolean;
}

export interface Chart {
	readonly title: string;
	readonly note: string;
	readonly unit: string;
	readonly series: readonly Series[];
	readonly limit?: number | undefined;
	/** Two such charts stand next to each other. */
	readonly isHalf?: boolean;
}

export const sum = (samples: Samples, value: Value): number => samples.reduce((total, sample) => total + value(sample), 0);
export const highest = (samples: Samples, value: Value): number => samples.reduce((top, sample) => Math.max(top, value(sample)), 0);
const perSecond =
	(value: Value) =>
	(samples: Samples): number =>
		sum(samples, value) / sum(samples, ({ load }) => load.seconds);
/** Measurements can have different lengths. */
export const average = (value: Value): ((samples: Samples) => number) => perSecond(sample => value(sample) * sample.load.seconds);

const KB_IN_MB = 1024;
/** The same part of the system has the same color in every chart. */
const CONTAINER = 'var(--series-1)',
	CLIENT = 'var(--series-2)',
	SERVER = 'var(--series-3)';

export const defineCharts = (limits: Limits): readonly Chart[] => [
	{
		title: 'Processor',
		note: '100% is one whole core',
		unit: '%',
		series: [
			{ name: 'Whole container', color: CONTAINER, value: average(({ load }) => load.cpuPercent) },
			{ name: 'Client', color: CLIENT, value: average(({ load }) => load.clientCpuPercent), isProgram: true },
			{ name: 'Server', color: SERVER, value: average(({ load }) => load.serverCpuPercent), isProgram: true },
			{ name: 'Tester', value: average(({ load }) => load.testerCpuPercent) },
			{
				name: 'Git, ripgrep, shell and others',
				value: average(({ load }) =>
					// The kernel counts single processes less exactly than the container.
					Math.max(0, load.cpuPercent - load.clientCpuPercent - load.serverCpuPercent - load.testerCpuPercent),
				),
			},
		],
		limit: limits.cpus && limits.cpus * 100,
	},
	{
		title: 'Memory',
		note:
			'The lines of the client and the server break where the program was started again. Both include the files of Node, which the ' +
			'container does not count, so together they can be higher',
		unit: 'MB',
		series: [
			{ name: 'Whole container', color: CONTAINER, value: average(({ load }) => load.memoryMB) },
			{ name: 'Client', color: CLIENT, value: average(({ clientMB }) => clientMB), isProgram: true },
			{ name: 'Server', color: SERVER, value: average(({ serverMB }) => serverMB), isProgram: true },
		],
	},
	{
		title: 'Disk write',
		note: 'KB per second',
		unit: 'KB/s',
		series: [{ name: 'Written', color: CONTAINER, value: perSecond(({ load }) => load.diskWriteMB * KB_IN_MB) }],
		isHalf: true,
	},
	{
		title: 'Disk read',
		note: 'KB per second',
		unit: 'KB/s',
		series: [{ name: 'Read', color: CONTAINER, value: perSecond(({ load }) => load.diskReadMB * KB_IN_MB) }],
		isHalf: true,
	},
	{
		title: 'Network',
		note: 'Received and sent, KB per second. The test runs without a network, so 0 is right',
		unit: 'KB/s',
		series: [
			{ name: 'Received and sent', color: CONTAINER, value: perSecond(({ load }) => (load.networkInMB + load.networkOutMB) * KB_IN_MB) },
		],
		isHalf: true,
	},
	{
		title: 'Longest wait for the program',
		note: 'From the last key to the expected screen, in milliseconds',
		unit: 'ms',
		series: [
			{ name: 'Longest wait', color: CONTAINER, value: samples => highest(samples, ({ slowestMs }) => slowestMs) },
			{ name: 'Actions', unit: '', value: samples => sum(samples, ({ actions }) => actions) },
		],
		isHalf: true,
	},
];
