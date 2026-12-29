/** What the panels say about a layer and the items in it. */

import { NO_CRIME_DATA, totals } from './crime.ts';
import { ago, clock, day, dollars, MINUTE, month, plural, yearly } from './format.ts';
import { MEASURES, SEVERITY, type Home, type Item, type Key, type Layer, type Measure, type Stream } from './layers.ts';

/** How old a layer is, and whether that is too old. */
export function age(layer: Layer, now: Date): { stale: boolean; label: string } {
	const minutes = Math.floor((now.getTime() - Date.parse(layer.updated_at)) / MINUTE);
	return minutes >= layer.stale_after_minutes
		? { stale: true, label: `Not updated since ${clock(layer.updated_at, now)}` }
		: { stale: false, label: ago(layer.updated_at, now) };
}

/** What a layer holds, in one line. */
export function summary(key: Key, layer: Layer, stale: boolean, measure: Measure): string {
	const count = layer.features.length;
	const first = layer.features[0]?.properties;
	if (key === 'weather') {
		if (count) return `${count} in effect`;
		return stale ? 'None were in effect at the last update' : 'None in effect';
	}
	if (!first) return 'Nothing reported';
	if (key === 'streams') return `${plural(count, 'gauge')}, fastest rising first`;
	if (key === 'crime') {
		const reports = totals(layer as Layer<'crime'>).reduce((sum, [, count]) => sum + count, 0);
		return `${plural(reports, 'report')} in 7 days. Each county counts in its own way, so don't compare them. ${NO_CRIME_DATA}`;
	}
	if (key === 'news') return `${plural(count, 'headline')} from the last 7 days`;
	if (key === 'official') return `${plural(count, 'announcement')} from the last 14 days`;
	return `${MEASURES[measure].label}, ${month((first as Home).month)}`;
}

/** One item as a line in its panel. */
export interface Row {
	name: string;
	note: string;
	value: string;
	color?: string;
	trend?: number[] | null;
	/** the page this comes from, for lines that quote someone */
	source?: { name: string; url: string };
}

export function row(item: Item, now: Date, measure: Measure): Row {
	switch (item.key) {
		case 'weather': {
			const { title, area_names, expires_at, severity } = item.properties;
			const until = expires_at ? `Until ${clock(expires_at, now)} · ` : '';
			return {
				name: title,
				note: until + area_names.join(', '),
				value: severity,
				color: SEVERITY[severity as keyof typeof SEVERITY] ?? 'notice'
			};
		}
		case 'streams': {
			const { name, value, unit, trend } = item.properties;
			return { name, note: movement(item.properties, now), value: `${value.toFixed(2)} ${unit}`, trend };
		}
		case 'crime': {
			const { name, reports, first_day, last_day } = item.properties;
			const note = `${day(first_day)} to ${day(last_day)}`;
			return { name, note, value: plural(reports, 'report') };
		}
		case 'homes': {
			const p = item.properties;
			return measure === 'rent'
				? { name: p.name, note: yearly(p.rent_change), value: dollars(p.rent ?? 0), trend: p.rent_trend }
				: { name: p.name, note: yearly(p.home_value_change), value: dollars(p.home_value), trend: p.trend };
		}
		case 'news':
		case 'official': {
			const { title, outlet, source_url, observed_at } = item.properties;
			const source = { name: outlet, url: source_url };
			return { name: title, note: `${outlet} · ${ago(observed_at, now)}`, value: '', source };
		}
	}
}

/** The most severe alerts, the fastest rising creeks and the newest stories come first. Everything
 * else is by name, so no place is ranked. */
export function sorted(layer: Layer, key: Key): Item[] {
	const urgency = ['extreme', 'severe', 'moderate', 'minor', 'unknown'];
	const order = ({ key, properties }: Item) => {
		if (key === 'weather') return urgency.indexOf(properties.severity);
		if (key === 'streams') return -rise(properties);
		if (key === 'news' || key === 'official') return -Date.parse(properties.observed_at);
		return 0;
	};
	return layer.features
		.map(({ properties }) => ({ key, properties }) as Item)
		.sort((a, b) => order(a) - order(b) || label(a).localeCompare(label(b)));
}

const label = ({ properties }: Item) => ('title' in properties ? properties.title : properties.name);
const rise = ({ value, trend }: Stream) => value - (trend?.[0] ?? value);

/** "Up 0.42 ft since 5:15 PM" */
export function movement(stream: Stream, now: Date): string {
	if (!stream.trend_from || (stream.trend?.length ?? 0) < 2) return '';
	const since = `since ${clock(stream.trend_from, now)}`;
	const change = rise(stream);
	if (Math.abs(change) < 0.05) return `Steady ${since}`;
	return `${change > 0 ? 'Up' : 'Down'} ${Math.abs(change).toFixed(2)} ${stream.unit} ${since}`;
}

/** Points for an SVG line. A change under 2% is drawn nearly flat, so noise doesn't look like news. */
export function points(values: number[], width: number, height: number): string {
	const low = Math.min(...values);
	const high = Math.max(...values);
	const span = Math.max(high - low, Math.abs(high) * 0.02, 0.01);
	const middle = (high + low) / 2;
	return values
		.map((value, i) => {
			const x = (i / (values.length - 1)) * width;
			const y = height / 2 - ((value - middle) / span) * height;
			return `${x.toFixed(1)},${y.toFixed(1)}`;
		})
		.join(' ');
}
