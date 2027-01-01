/** The crime layer: its types and colors, its totals, and its dots on the map. */

import type { FeatureCollection, MultiPolygon, Polygon, Position } from 'geojson';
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

/** One dot per report, spread evenly over its ZIP code or town, same types together in the order.
 * The police don't say where it happened, and a pile in the middle would look like a place. */
export function dots(layer: Layer<'crime'>): FeatureCollection {
	const features = layer.features.flatMap(({ geometry, properties: { id, by_type } }) => {
		const colors = by_type.flatMap(([type, count]) => Array<string>(count).fill(crimeColor(type)));
		return spread(geometry as Polygon | MultiPolygon, colors.length).map((coordinates, i) => ({
			type: 'Feature' as const,
			geometry: { type: 'Point' as const, coordinates },
			properties: { id, color: colors[i] }
		}));
	});
	return { type: 'FeatureCollection', features };
}

/** Evenly spaced points inside an area. The same area always gives the same points, so dots don't
 * jump when the data is refreshed. */
export function spread(area: Polygon | MultiPolygon, count: number): Position[] {
	const rings = area.type === 'Polygon' ? area.coordinates : area.coordinates.flat();
	const xs = rings.flat().map(([x]) => x);
	const ys = rings.flat().map(([, y]) => y);
	const [left, bottom] = [Math.min(...xs), Math.min(...ys)];
	const [width, height] = [Math.max(...xs) - left, Math.max(...ys) - bottom];
	const points: Position[] = [];
	// steps of these two fractions fill a square evenly (the R2 sequence); keep what lands inside
	for (let i = 1; points.length < count && i < 100_000; i++) {
		const point = [left + ((i * 0.7548776662) % 1) * width, bottom + ((i * 0.569840291) % 1) * height];
		if (inside(point, rings)) points.push(point);
	}
	return points;
}

/** Crossing an odd number of edges on the way out means inside, and holes take care of themselves. */
function inside([x, y]: Position, rings: Position[][]): boolean {
	let odd = false;
	for (const ring of rings) {
		for (let i = 1; i < ring.length; i++) {
			const [[x1, y1], [x2, y2]] = [ring[i - 1], ring[i]];
			if (y1 > y !== y2 > y && x < x1 + ((y - y1) / (y2 - y1)) * (x2 - x1)) odd = !odd;
		}
	}
	return odd;
}
