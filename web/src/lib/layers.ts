import type { Feature, FeatureCollection, Geometry } from 'geojson';

export interface Alert {
	id: string;
	title: string;
	severity: 'extreme' | 'severe' | 'moderate' | 'minor' | 'unknown';
	description: string | null;
	instruction: string | null;
	source_url: string;
	observed_at: string;
	expires_at: string | null;
	area_names: string[];
}

export interface Stream {
	id: string;
	name: string;
	area_name: string;
	value: number;
	unit: string;
	observed_at: string;
	source_url: string;
}

export interface School {
	id: string;
	name: string;
	division: string;
	address: string;
	grades: string;
	students: number | null;
	year: number | null;
	reading: number | null;
	reading_target: number | null;
	math: number | null;
	math_target: number | null;
	absent: number | null;
	absent_target: number | null;
	targets_met: 0 | 1 | 2 | null;
	source_url: string;
}

export interface Crime {
	id: string;
	name: string;
	first_day: string;
	last_day: string;
	reports: number;
	by_type: [string, number][];
}

export interface Home {
	id: string;
	name: string;
	month: string;
	home_value: number;
	home_value_change: number | null;
	rent: number | null;
	rent_change: number | null;
}

interface Properties {
	weather: Alert;
	streams: Stream;
	schools: School;
	crime: Crime;
	homes: Home;
}

export type Key = keyof Properties;

export interface Layer<K extends Key = Key> extends FeatureCollection<Geometry, Properties[K]> {
	source: { name: string; url: string; license: string };
	updated_at: string;
	stale_after_minutes: number;
}

export type Layers = { [K in Key]?: Layer<K> };

/** One thing on the map: which layer it is in, and its data. */
export type Item = { [K in Key]: { key: K; properties: Properties[K] } }[Key];

/** The panel, top to bottom. `on` layers show when the page opens. */
export const GROUPS: { title: string; layers: { key: Key; title: string; on: boolean }[] }[] = [
	{
		title: 'Right now',
		layers: [
			{ key: 'weather', title: 'Weather and flood alerts', on: true },
			{ key: 'streams', title: 'Stream levels', on: false }
		]
	},
	{
		title: 'Community',
		layers: [
			{ key: 'schools', title: 'School results', on: true },
			{ key: 'crime', title: 'Crime reports', on: false },
			{ key: 'homes', title: 'Home values and rents', on: false }
		]
	}
];

/** Colors are names of tokens in tokens.css. The map and the legends both use these. */
export const SEVERITY = { extreme: 'warning', severe: 'warning', moderate: 'watch' } as const;
export const TARGETS = [
	{ met: 2, color: 'both', label: 'Meets both' },
	{ met: 1, color: 'one', label: 'Meets one' },
	{ met: 0, color: 'neither', label: 'Meets neither' }
] as const;
export const HOME_STEPS = [
	{ from: 0, color: 'home-1', label: 'Under $500k' },
	{ from: 500_000, color: 'home-2', label: '$500–650k' },
	{ from: 650_000, color: 'home-3', label: '$650–800k' },
	{ from: 800_000, color: 'home-4', label: '$800k–1M' },
	{ from: 1_000_000, color: 'home-5', label: 'Over $1M' }
] as const;

const MINUTE = 60_000;
const DAY = 24 * 60;

export function age(layer: Layer, now: Date): { stale: boolean; label: string } {
	const minutes = Math.floor((now.getTime() - Date.parse(layer.updated_at)) / MINUTE);
	if (minutes >= layer.stale_after_minutes) {
		return { stale: true, label: `Not updated since ${clock(layer.updated_at, now)}` };
	}
	const [count, unit] =
		minutes < 60 ? [minutes, 'min'] : minutes < DAY ? [minutes / 60, 'hour'] : [minutes / DAY, 'day'];
	const whole = Math.floor(count);
	if (whole < 1) return { stale: false, label: 'Updated just now' };
	return {
		stale: false,
		label: `Updated ${whole} ${unit}${unit !== 'min' && whole > 1 ? 's' : ''} ago`
	};
}

/** Alerts end on time even if the source stops updating. */
export function current(layer: Layer<'weather'>, now: Date): Layer<'weather'> {
	const features = layer.features.filter(
		({ properties: p }) => !p.expires_at || Date.parse(p.expires_at) > now.getTime()
	);
	return { ...layer, features };
}

/** What a layer holds, in one line. */
export function summary(key: Key, layer: Layer, stale: boolean): string {
	const count = layer.features.length;
	const first = layer.features[0]?.properties;
	if (key === 'weather') {
		if (count) return `${count} in effect`;
		return stale ? 'None were in effect at the last update' : 'None in effect';
	}
	if (!first) return 'Nothing reported';
	if (key === 'streams') return `${count} gauges`;
	if (key === 'schools') {
		const year = Math.max(...(layer as Layer<'schools'>).features.map((f) => f.properties.year ?? 0));
		return `${count} public schools, ${schoolYear(year)}`;
	}
	if (key === 'crime') {
		const { first_day, last_day } = first as Crime;
		return `Fairfax County, ${day(first_day)} to ${day(last_day)}`;
	}
	return month((first as Home).month);
}

/** The name and headline value of one item, for lists. */
export function row(item: Item): { name: string; value: string } {
	switch (item.key) {
		case 'weather':
			return { name: item.properties.title, value: item.properties.severity };
		case 'streams':
			return {
				name: item.properties.name,
				value: `${item.properties.value.toFixed(2)} ${item.properties.unit}`
			};
		case 'schools': {
			const met = TARGETS.find((t) => t.met === item.properties.targets_met);
			return { name: item.properties.name, value: met?.label ?? 'No results' };
		}
		case 'crime':
			return { name: item.properties.name, value: String(item.properties.reports) };
		case 'homes':
			return { name: item.properties.name, value: dollars(item.properties.home_value) };
	}
}

export function find(layers: Layers, key: Key, id: string): (Item & Pick<Feature, 'geometry'>) | undefined {
	const feature = layers[key]?.features.find((f) => f.properties.id === id);
	return feature && ({ key, ...feature } as unknown as Item & Pick<Feature, 'geometry'>);
}

export const dollars = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;
export const schoolYear = (end: number) => `${end - 1}–${String(end).slice(2)} results`;

// Plain dates, such as 2026-12-21, have no time zone. Read and write them both in UTC.
const day = (date: string) =>
	new Date(date).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
const month = (date: string) =>
	new Date(date).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2:10 PM", or "Mon 2:10 PM" on another day. Always Northern Virginia time. */
export function clock(iso: string, now: Date): string {
	const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
		date.toLocaleString('en-US', { timeZone: 'America/New_York', ...options });
	const date = new Date(iso);
	const time = format(date, { hour: 'numeric', minute: '2-digit' });
	if (format(date, { dateStyle: 'short' }) === format(now, { dateStyle: 'short' })) return time;
	const withinWeek = Math.abs(date.getTime() - now.getTime()) < 6 * DAY * MINUTE;
	const weekday = withinWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
	return `${format(date, weekday as Intl.DateTimeFormatOptions)} ${time}`;
}

/** The weather service wraps its text at 69 characters. Keep only paragraphs and bullets. */
export function unwrap(text: string): string {
	return text.replace(/([^\n])\n(?!\n|\s*[-*] )/g, '$1 ').trim();
}
