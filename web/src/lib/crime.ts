/** The crime layer: its types and colors, its totals, and its shades on the map. */

import type { Crime, Layer } from './layers.ts';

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

/** The counties whose police publish reports (GEOID). The rest of the map is hatched. */
export const COUNTED = ['51059', '51107', '51153'];
export const NO_CRIME_DATA = 'No data yet for Arlington, Alexandria and the smaller cities.';

/** Crime reports by type across all ZIP codes, most first. */
export function totals(layer: Layer<'crime'>): [type: string, count: number][] {
	const sums = new Map<string, number>();
	for (const { properties } of layer.features) {
		for (const [type, count] of properties.by_type) sums.set(type, (sums.get(type) ?? 0) + count);
	}
	return [...sums].sort((a, b) => b[1] - a[1]);
}

/** All types together, and the color of one type when it is chosen in a legend. */
export const ALL_CRIME = 'crime-all';
export const crimeShown = (highlight: string | null) =>
	highlight?.startsWith('crime-') ? highlight : ALL_CRIME;

/** How many reports an area has in a color. */
export const count = ({ reports, by_type }: Crime, color: string) =>
	color === ALL_CRIME
		? reports
		: by_type.reduce((sum, [type, n]) => sum + (crimeColor(type) === color ? n : 0), 0);

/** More reports, stronger color. One type has fewer reports than all together, so its steps are smaller. */
export function shades(color: string): { from: number; label: string; opacity: number }[] {
	const starts = color === ALL_CRIME ? [0, 1, 5, 10, 20] : [0, 1, 2, 5, 10];
	return starts.map((from, i) => {
		const to = starts[i + 1] - 1;
		const label = i === 4 ? `${from}+` : to === from ? `${from}` : `${from}–${to}`;
		return { from, label, opacity: [0, 0.22, 0.45, 0.68, 0.92][i] };
	});
}

/** Which of its shades a number gets. */
export const levelOf = (n: number, color: string) =>
	shades(color).findLastIndex(({ from }) => n >= from);
