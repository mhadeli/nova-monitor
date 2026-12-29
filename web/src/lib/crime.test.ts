import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dots, totals } from './crime.ts';
import type { Layer } from './layers.ts';

const crime = {
	features: [
		[['Theft', 2], ['Drugs', 1]],
		[['Drugs', 4]]
	].map((by_type) => ({ geometry: null, properties: { by_type } }))
} as unknown as Layer<'crime'>;

test('crime totals add up across ZIP codes, largest first', () => {
	assert.deepEqual(totals(crime), [['Drugs', 5], ['Theft', 2]]);
});

test('every crime report is one dot in the color of its type, and no two overlap', () => {
	const all = dots(crime).features.map(({ properties }) => properties!);
	assert.deepEqual(
		all.map(({ color }) => color),
		['crime-1', 'crime-1', 'crime-4', 'crime-4', 'crime-4', 'crime-4', 'crime-4']
	);
	const group = all.slice(3).map(({ offset }) => offset);
	for (const [i, a] of group.entries()) {
		for (const b of group.slice(i + 1)) assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > 4);
	}
});
