/** The crime layer: its types and colors, its totals, and its dots on the map. */

import type { FeatureCollection } from 'geojson';
import type { Layer } from './layers.ts';

/** Color is the name of a token in tokens.css. */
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
