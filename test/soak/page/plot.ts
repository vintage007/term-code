/** One chart: lines in time, with a cursor that shows the numbers. */
import type { Chart, Samples, Series } from './charts.js';
import { clock, duration, element, format, formatWithUnit, key, setAttributes, shape } from './dom.js';

const HEIGHT = 200,
	MARGIN = { top: 12, right: 12, bottom: 24, left: 52 } as const;
const MAX_Y_PARTS = 4,
	/** Room for one label on the time axis. */
	TIME_LABEL_PX = 70;
const MINUTE_MS = 60_000;
/** The distance between the labels on the time axis. */
const TIME_STEPS_MINUTES = [1, 2, 5, 10, 15, 30, 60, 120, 180, 240, 360, 720, 1440];
const TOOLTIP_GAP = 14;

export interface Point {
	readonly samples: Samples;
	readonly fromMs: number;
	readonly toMs: number;
}

/** A time when the "person" worked as fast as possible. */
export interface Burst {
	readonly fromMs: number;
	readonly toMs: number;
}

export interface PlotData {
	readonly startedMs: number;
	readonly points: readonly Point[];
	readonly bursts: readonly Burst[];
}

/** The smallest of 1, 2, 2.5, 5, 10, 20… that divides the axis into at most the given number of parts. */
function niceStep(top: number, parts: number): number {
	const power = 10 ** Math.floor(Math.log10(top / parts));
	return [1, 2, 2.5, 5, 10].map(factor => factor * power).find(step => step * parts >= top)!;
}

export class Plot {
	readonly card: HTMLElement;
	private readonly lines: readonly Series[];
	private readonly values: readonly (readonly number[])[];
	private readonly svg: SVGElement;
	private readonly crosshair: SVGElement;
	private readonly dots: readonly SVGElement[];
	private readonly tooltip = element('div', 'tooltip');
	private readonly maximum: number;
	private readonly step: number;
	private width = 0;
	private cursor: number | undefined;

	/** `onCursor` lets all charts show the same moment. */
	constructor(
		private readonly chart: Chart,
		private readonly data: PlotData,
		private readonly onCursor: (index: number | undefined) => void,
	) {
		this.lines = chart.series.filter(({ color }) => color);
		this.values = this.lines.map(({ value }) => data.points.map(({ samples }) => value(samples)));
		// A chart with zeros alone still needs an axis.
		const top = Math.max(...this.values.flat(), chart.limit ?? 0) || 1;
		this.step = niceStep(top, MAX_Y_PARTS);
		this.maximum = Math.ceil(top / this.step) * this.step;
		this.svg = shape('svg', {
			height: HEIGHT,
			role: 'img',
			tabindex: 0,
			'aria-label': `${chart.title}. The numbers are in the table below.`,
		});
		this.crosshair = shape('line', { y1: MARGIN.top, y2: HEIGHT - MARGIN.bottom, stroke: 'var(--text-secondary)' });
		this.dots = this.lines.map(({ color }) => shape('circle', { r: 4, fill: color!, stroke: 'var(--surface)', 'stroke-width': 2 }));
		this.tooltip.hidden = true;
		const legend = this.lines.length > 1 ? [element('div', 'legend', ...this.lines.map(({ name, color }) => key(color, name)))] : [],
			plot = element('div', 'plot', this.svg, this.tooltip);
		this.card = element(
			'section',
			chart.isHalf ? 'chart half' : 'chart',
			element('h2', '', chart.title),
			element('p', '', chart.note),
			...legend,
			plot,
		);
		this.listen();
	}

	/** Needs the width of the card, so it works only on a card that is already on the page. */
	draw(): void {
		this.width = this.svg.getBoundingClientRect().width;
		this.svg.replaceChildren(
			...this.drawBursts(),
			...this.drawValueAxis(),
			...this.drawTimeAxis(),
			...this.drawLimit(),
			...this.lines.map((line, index) => this.drawLine(line, this.values[index]!)),
			this.crosshair,
			...this.dots,
		);
		this.showCursor(this.cursor);
	}

	showCursor(index: number | undefined): void {
		this.cursor = index;
		const visibility = index === undefined ? 'hidden' : 'visible',
			x = index === undefined ? 0 : this.middle(index);
		setAttributes(this.crosshair, { visibility, x1: x, x2: x });
		for (const [line, dot] of this.dots.entries()) {
			setAttributes(dot, { visibility, cx: x, cy: index === undefined ? 0 : this.y(this.values[line]![index]!) });
		}
	}

	private x(ms: number): number {
		const { points } = this.data,
			from = points[0]!.fromMs;
		return MARGIN.left + ((ms - from) / (points.at(-1)!.toMs - from)) * (this.width - MARGIN.left - MARGIN.right);
	}

	private y(value: number): number {
		return HEIGHT - MARGIN.bottom - (value / this.maximum) * (HEIGHT - MARGIN.top - MARGIN.bottom);
	}

	private middle(index: number): number {
		const { fromMs, toMs } = this.data.points[index]!;
		return this.x((fromMs + toMs) / 2);
	}

	private drawBursts(): SVGElement[] {
		const y = MARGIN.top,
			height = HEIGHT - MARGIN.top - MARGIN.bottom;
		return this.data.bursts.map(({ fromMs, toMs }) =>
			shape('rect', { x: this.x(fromMs), width: this.x(toMs) - this.x(fromMs), y, height, fill: 'var(--burst)' }),
		);
	}

	private drawValueAxis(): SVGElement[] {
		return Array.from({ length: Math.round(this.maximum / this.step) + 1 }, (_, index) => index * this.step).flatMap(value => {
			// Half a pixel makes a line of one pixel sharp.
			const y = Math.round(this.y(value)) + 0.5;
			return [
				shape('line', { x1: MARGIN.left, x2: this.width - MARGIN.right, y1: y, y2: y, stroke: value ? 'var(--grid)' : 'var(--axis)' }),
				shape('text', { x: MARGIN.left - 8, y: y + 4, 'text-anchor': 'end' }, format(value)),
			];
		});
	}

	private drawTimeAxis(): SVGElement[] {
		const { startedMs, points } = this.data,
			from = points[0]!.fromMs - startedMs,
			to = points.at(-1)!.toMs - startedMs,
			maxLabels = Math.max(1, Math.floor(this.width / TIME_LABEL_PX)),
			step =
				(TIME_STEPS_MINUTES.find(minutes => (to - from) / (minutes * MINUTE_MS) <= maxLabels) ?? TIME_STEPS_MINUTES.at(-1)!) * MINUTE_MS,
			labels: SVGElement[] = [];
		for (let time = Math.ceil(from / step) * step; time <= to; time += step) {
			labels.push(shape('text', { x: this.x(startedMs + time), y: HEIGHT - 6, 'text-anchor': 'middle' }, duration(time)));
		}
		return labels;
	}

	private drawLimit(): SVGElement[] {
		const { limit, unit } = this.chart;
		if (!limit) {
			return [];
		}
		const y = this.y(limit),
			right = this.width - MARGIN.right;
		return [
			shape('line', { x1: MARGIN.left, x2: right, y1: y, y2: y, class: 'limit' }),
			shape('text', { x: right, y: y + 16, 'text-anchor': 'end' }, `Limit ${formatWithUnit(limit, unit)}`),
		];
	}

	private drawLine({ color, isProgram }: Series, values: readonly number[]): SVGElement {
		const { points } = this.data,
			parts = values.map((value, index) => {
				const position = `${this.middle(index).toFixed(1)} ${this.y(value).toFixed(1)}`,
					isConnected = index > 0 && (!isProgram || points[index - 1]!.samples[0]!.session === points[index]!.samples[0]!.session);
				// A line without a length is a dot, so a session with a single point is visible too.
				return isConnected ? `L${position}` : `M${position}h0`;
			});
		return shape('path', { class: 'line', stroke: color!, d: parts.join('') });
	}

	private listen(): void {
		this.svg.addEventListener('pointermove', event => {
			const x = event.clientX - this.svg.getBoundingClientRect().left,
				distances = this.data.points.map((_, index) => Math.abs(this.middle(index) - x));
			this.choose(distances.indexOf(Math.min(...distances)));
		});
		this.svg.addEventListener('keydown', event => {
			const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
			if (move) {
				event.preventDefault();
				this.choose(Math.min(this.data.points.length - 1, Math.max(0, (this.cursor ?? 0) + move)));
			}
		});
		for (const name of ['pointerleave', 'blur']) {
			this.svg.addEventListener(name, () => this.choose(undefined));
		}
	}

	private choose(index: number | undefined): void {
		this.onCursor(index);
		this.tooltip.hidden = index === undefined;
		if (index === undefined) {
			return;
		}
		const { samples, toMs } = this.data.points[index]!,
			{ session, pace } = samples.at(-1)!;
		this.tooltip.replaceChildren(
			element('div', '', `${clock(toMs)}, ${duration(toMs - this.data.startedMs)} from the start`),
			element('div', '', `Session ${session}, ${pace === 'burst' ? 'fast pace' : 'pace of a person'}`),
			...this.chart.series.map(({ name, color, unit = this.chart.unit, value }) =>
				key(color, element('b', '', formatWithUnit(value(samples), unit)), name),
			),
		);
		const x = this.middle(index),
			fits = x + TOOLTIP_GAP + this.tooltip.offsetWidth <= this.width;
		this.tooltip.style.left = `${fits ? x + TOOLTIP_GAP : Math.max(0, x - TOOLTIP_GAP - this.tooltip.offsetWidth)}px`;
	}
}
