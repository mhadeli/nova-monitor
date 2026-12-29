import type { Feature, FeatureCollection, Geometry, MultiPolygon, Polygon } from 'geojson';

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
	/** levels over the last 24 hours, oldest first */
	trend?: number[];
	trend_from?: string;
	source_url: string;
}

export interface Crime {
	id: string;
	/** which of the layer's sources counted these */
	source: string;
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
	/** the last 13 months, oldest first */
	trend?: number[];
	rent: number | null;
	rent_change: number | null;
	rent_trend?: number[] | null;
}

/** A headline. The story itself stays on the publisher's site. */
export interface Story {
	id: string;
	title: string;
	outlet: string;
	source_url: string;
	observed_at: string;
	/** the area its title names, if any. The shape is this area, or everywhere the source covers. */
	place: string | null;
}

interface Properties {
	weather: Alert;
	streams: Stream;
	crime: Crime;
	homes: Home;
	news: Story;
	official: Story;
}

export type Key = keyof Properties;

export interface Layer<K extends Key = Key> extends FeatureCollection<Geometry, Properties[K]> {
	sources: Record<string, { name: string; url: string; license: string }>;
	updated_at: string;
	stale_after_minutes: number;
}

export type Layers = { [K in Key]?: Layer<K> };

/** One thing on the page: which layer it is in, and its data. */
export type Item = { [K in Key]: { key: K; properties: Properties[K] } }[Key];

/** The panels, in order. Those with `on` are also map layers, and `on` ones show at first. */
export const PANELS: { key: Key; title: string; on?: boolean }[] = [
	{ key: 'weather', title: 'Weather and floods', on: true },
	{ key: 'news', title: 'Local news' },
	{ key: 'official', title: 'Police and county news' },
	{ key: 'streams', title: 'Creek and river levels', on: false },
	{ key: 'crime', title: 'Crime reports', on: true },
	{ key: 'homes', title: 'Home values and rents', on: true }
];

/** Colors are names of tokens in tokens.css. The map and the legends both use these. */
export const SEVERITY = { extreme: 'warning', severe: 'warning', moderate: 'watch' } as const;
export const CRIMES = [
	{ color: 'crime-1', types: ['Theft'] },
	{ color: 'crime-2', types: ['Assault and threats'] },
	{ color: 'crime-3', types: ['Vandalism'] },
	{ color: 'crime-4', types: ['Drugs'] },
	{ color: 'crime-5', types: ['Vehicle theft'] },
	{ color: 'crime-6', types: ['Weapons'] },
	{ color: 'crime-7', types: ['Fraud and forgery'] },
	{ color: 'crime-8', types: ['Burglary', 'Robbery'] },
	{ color: 'crime-other', types: ['Other'] }
];
export const crimeColor = (type: string) =>
	CRIMES.find(({ types }) => types.includes(type))?.color ?? 'crime-other';

/** Empty places on the crime map need an explanation. */
export const NO_CRIME_DATA = 'No data yet for Arlington, Alexandria and the smaller cities.';

/** The home layer shows one of these at a time. */
export const MEASURES = {
	home_value: {
		label: 'Home values',
		steps: [
			{ from: 0, color: 'home-1', label: 'Under $500k' },
			{ from: 500_000, color: 'home-2', label: '$500–650k' },
			{ from: 650_000, color: 'home-3', label: '$650–800k' },
			{ from: 800_000, color: 'home-4', label: '$800k–1M' },
			{ from: 1_000_000, color: 'home-5', label: 'Over $1M' }
		]
	},
	rent: {
		label: 'Rents',
		steps: [
			{ from: 0, color: 'home-1', label: 'Under $2,250' },
			{ from: 2250, color: 'home-2', label: '$2,250–2,400' },
			{ from: 2400, color: 'home-3', label: '$2,400–2,650' },
			{ from: 2650, color: 'home-4', label: '$2,650–2,850' },
			{ from: 2850, color: 'home-5', label: 'Over $2,850' }
		]
	}
};
export type Measure = keyof typeof MEASURES;

const MINUTE = 60_000;
const DAY = 24 * 60;

export function age(layer: Layer, now: Date): { stale: boolean; label: string } {
	const minutes = Math.floor((now.getTime() - Date.parse(layer.updated_at)) / MINUTE);
	return minutes >= layer.stale_after_minutes
		? { stale: true, label: `Not updated since ${clock(layer.updated_at, now)}` }
		: { stale: false, label: ago(layer.updated_at, now) };
}

export function ago(iso: string, now: Date): string {
	const minutes = Math.floor((now.getTime() - Date.parse(iso)) / MINUTE);
	const [count, unit] =
		minutes < 60 ? [minutes, 'min'] : minutes < DAY ? [minutes / 60, 'hour'] : [minutes / DAY, 'day'];
	const whole = Math.floor(count);
	if (whole < 1) return 'Just now';
	return `${whole} ${unit}${unit !== 'min' && whole > 1 ? 's' : ''} ago`;
}

type Area = Polygon | MultiPolygon;

/** The National Weather Service's own answer, turned into our weather layer. This mirrors nws.py and
 * weather_alerts.sql, which make the hourly copy for when the service can't be reached. */
export function liveAlerts(
	raw: FeatureCollection<Area | null>,
	counties: FeatureCollection<Area>,
	now: Date
): Layer<'weather'> {
	const features = raw.features.flatMap(({ geometry, properties: p }) => {
		// SAME codes are county codes with a digit in front
		const codes = p!.geocode.SAME.map((code: string) => code.slice(1));
		const areas = counties.features.filter(({ properties }) => codes.includes(properties!.GEOID));
		if (!areas.length || p!.messageType === 'Cancel') return [];
		const properties: Alert = {
			id: `nws:${p!.id}`,
			title: p!.event,
			severity: p!.severity.toLowerCase(),
			description: p!.description,
			instruction: p!.instruction,
			source_url: p!['@id'],
			observed_at: p!.sent,
			expires_at: p!.ends ?? p!.expires,
			area_names: areas.map(({ properties }) => properties!.NAME).sort()
		};
		// alerts issued by county have no shape of their own
		const shape: Area = geometry ?? {
			type: 'MultiPolygon',
			coordinates: areas.flatMap(({ geometry: area }) =>
				area.type === 'Polygon' ? [area.coordinates] : area.coordinates
			)
		};
		return [{ type: 'Feature' as const, geometry: shape, properties }];
	});
	const nws = {
		name: 'National Weather Service',
		url: 'https://www.weather.gov/lwx/',
		license: 'Public domain (US government)'
	};
	return {
		type: 'FeatureCollection',
		sources: { nws },
		updated_at: now.toISOString(),
		stale_after_minutes: 20,
		features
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
export function summary(key: Key, layer: Layer, stale: boolean, measure: Measure): string {
	const count = layer.features.length;
	const first = layer.features[0]?.properties;
	if (key === 'weather') {
		if (count) return `${count} in effect`;
		return stale ? 'None were in effect at the last update' : 'None in effect';
	}
	if (!first) return 'Nothing reported';
	if (key === 'streams') return `${count} gauges, fastest rising first`;
	if (key === 'crime') {
		const reports = totals(layer as Layer<'crime'>).reduce((sum, [, count]) => sum + count, 0);
		return `${reports} reports in 7 days. Each county counts in its own way, so don't compare them. ${NO_CRIME_DATA}`;
	}
	if (key === 'news') return `${count} ${count === 1 ? 'headline' : 'headlines'} from the last 7 days`;
	if (key === 'official') return `${count} announcements from the last 14 days`;
	return `${MEASURES[measure].label}, ${month((first as Home).month)}`;
}

/** Crime reports by type across all ZIP codes, most first. */
export function totals(layer: Layer<'crime'>): [type: string, count: number][] {
	const sums = new Map<string, number>();
	for (const { properties } of layer.features) {
		for (const [type, count] of properties.by_type) sums.set(type, (sums.get(type) ?? 0) + count);
	}
	return [...sums].sort((a, b) => b[1] - a[1]);
}

/** Pixels between the dots of one group. */
const SPACING = 4.8;
export const groupRadius = (reports: number) => SPACING * Math.sqrt(reports);

/** One dot per report, packed in a spiral around the middle of its ZIP code, same types together.
 * The offsets are pixels, so a dot never points at a street, however far you zoom in. */
export function dots(layer: Layer<'crime'>): FeatureCollection {
	const features = layer.features.flatMap(({ geometry, properties }) =>
		properties.by_type
			.flatMap(([type, count]) => Array<string>(count).fill(crimeColor(type)))
			.map((color, i) => {
				const angle = i * 2.39996; // the golden angle, which packs evenly
				const radius = groupRadius(i);
				const offset = [radius * Math.cos(angle), radius * Math.sin(angle)];
				return { type: 'Feature' as const, geometry, properties: { color, offset } };
			})
	);
	return { type: 'FeatureCollection', features };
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
			return { name, note, value: `${reports} ${reports === 1 ? 'report' : 'reports'}` };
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

export const yearly = (percent: number | null) =>
	percent === null ? '' : `${percent > 0 ? '+' : ''}${percent.toFixed(1)}% in a year`;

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

export function find(layers: Layers, key: Key, id: string): (Item & Pick<Feature, 'geometry'>) | undefined {
	const feature = layers[key]?.features.find((f) => f.properties.id === id);
	return feature && ({ key, ...feature } as unknown as Item & Pick<Feature, 'geometry'>);
}

export const dollars = (value: number) => `$${Math.round(value).toLocaleString('en-US')}`;

// Plain dates, such as 2026-12-21, have no time zone. Read and write them both in UTC.
export const day = (date: string) =>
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
