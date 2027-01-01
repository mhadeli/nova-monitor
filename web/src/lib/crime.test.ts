import type { Polygon } from 'geojson';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dots, spread, totals } from './crime.ts';
import type { Layer } from './layers.ts';

/** A square with a square hole in its middle. */
const area = (x: number): Polygon => ({
	type: 'Polygon',
	coordinates: [square(x, 0, 4), square(x + 1, 1, 2)]
});
const square = (x: number, y: number, size: number) => [
	[x, y],
	[x + size, y],
	[x + size, y + size],
	[x, y + size],
	[x, y]
];

const crime = {
	features: [
		[['Theft', 2], ['Drugs', 1]],
		[['Drugs', 4]]
	].map((by_type, i) => ({ geometry: area(i * 10), properties: { id: `zip ${i}`, by_type } }))
} as unknown as Layer<'crime'>;

test('crime totals add up across ZIP codes, largest first', () => {
	assert.deepEqual(totals(crime), [['Drugs', 5], ['Theft', 2]]);
});

test('every crime report is one dot in the color of its type, and leads to its area', () => {
	const all = dots(crime).features.map(({ properties }) => properties!);
	assert.deepEqual(
		all.map(({ color }) => color),
		['crime-1', 'crime-1', 'crime-4', 'crime-4', 'crime-4', 'crime-4', 'crime-4']
	);
	assert.deepEqual([...new Set(all.map(({ id }) => id))], ['zip 0', 'zip 1']);
});

test('dots are spread over the whole area, out of its holes, the same way every time', () => {
	const points = spread(area(0), 60);
	assert.equal(points.length, 60);
	for (const [x, y] of points) {
		assert.ok(x > 0 && x < 4 && y > 0 && y < 4);
		assert.ok(!(x > 1 && x < 3 && y > 1 && y < 3), 'in the hole');
	}
	// a pile, or a gap, would leave some side of the square with far more or fewer
	for (const side of [points.filter(([x]) => x < 1), points.filter(([, y]) => y > 3)]) {
		assert.ok(side.length >= 15 && side.length <= 25, `${side.length} on one side`);
	}
	assert.deepEqual(spread(area(0), 60), points);
});
