/** What the site shows: the layers, their data, and their colors and legends. */

import type { Feature, FeatureCollection, Geometry } from 'geojson';

export interface Crime {
	id: string;
	/** which of the layer's sources counted these */
	source: string;
	name: string;
	first_day: string;
	last_day: string;
	reports: number;
	by_type: [string, number][];
	/** where its number goes on the map */
	center: [number, number];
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
	/** from a second source, so a ZIP code can lack these */
	listed_month: string | null;
	for_sale: number | null;
	asking_price: number | null;
	days_on_market: number | null;
}

export interface Residents {
	id: string;
	name: string;
	/** the estimate is an average over these, such as "2020–2024" */
	years: string;
	population: number;
	/** the estimate can be this far off, up or down */
	margin: number | null;
}

/** A zoning case, or a data center with buildings to come. */
export interface Project {
	id: string;
	title: string;
	kind: 'Rezoning' | 'Special exception' | 'Data center';
	status: string;
	place: string;
	/** when a case was filed, or when the county last counted the buildings */
	as_of: string;
	/** buildings, for data centers */
	planned: number | null;
	built: number | null;
	source_url: string;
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
	crime: Crime;
	homes: Home;
	population: Residents;
	news: Story;
	official: Story;
	development: Project;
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
	{ key: 'news', title: 'Local news' },
	{ key: 'official', title: 'Police and county news' },
	{ key: 'crime', title: 'Crime reports', on: true },
	{ key: 'homes', title: 'Homes', on: false },
	{ key: 'population', title: 'Population', on: false },
	{ key: 'development', title: 'New development', on: false }
];

/** These have a shape to outline. The others are points, or whole counties. */
export const AREAS: Key[] = ['crime', 'homes', 'population'];

/** The home layer shows one of these at a time. Colors are names of tokens in tokens.css. */
export const MEASURES = {
	home_value: {
		label: 'Home values',
		month: 'month',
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
		month: 'month',
		steps: [
			{ from: 0, color: 'home-1', label: 'Under $2,250' },
			{ from: 2250, color: 'home-2', label: '$2,250–2,400' },
			{ from: 2400, color: 'home-3', label: '$2,400–2,650' },
			{ from: 2650, color: 'home-4', label: '$2,650–2,850' },
			{ from: 2850, color: 'home-5', label: 'Over $2,850' }
		]
	},
	for_sale: {
		label: 'For sale',
		month: 'listed_month',
		steps: [
			{ from: 0, color: 'home-1', label: 'Under 20 homes' },
			{ from: 20, color: 'home-2', label: '20–39' },
			{ from: 40, color: 'home-3', label: '40–59' },
			{ from: 60, color: 'home-4', label: '60–79' },
			{ from: 80, color: 'home-5', label: '80 or more' }
		]
	}
} as const;
export type Measure = keyof typeof MEASURES;

export const RESIDENTS = [
	{ from: 0, color: 'people-1', label: 'Under 10,000' },
	{ from: 10_000, color: 'people-2', label: '10,000–19,999' },
	{ from: 20_000, color: 'people-3', label: '20,000–29,999' },
	{ from: 30_000, color: 'people-4', label: '30,000–39,999' },
	{ from: 40_000, color: 'people-5', label: '40,000 or more' }
];

/** The two sorts of new development, each in its own color. */
export const BUILDS = [
	{ color: 'build-1', label: 'Zoning case, Fairfax' },
	{ color: 'build-2', label: 'Data center, Loudoun' }
];

/** One item and its shape, if its layer has it. */
export function find(layers: Layers, key: Key, id: string): (Item & Pick<Feature, 'geometry'>) | undefined {
	const feature = layers[key]?.features.find((f) => f.properties.id === id);
	return feature && ({ key, ...feature } as unknown as Item & Pick<Feature, 'geometry'>);
}
