import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ALL_CRIME, count, crimeShown, levelOf, shades, totals } from './crime.ts';
import type { Crime, Layer } from './layers.ts';

const area = (by_type: [string, number][]) =>
	({ by_type, reports: by_type.reduce((sum, [, n]) => sum + n, 0) }) as Crime;

test('crime totals add up across ZIP codes, largest first', () => {
	const areas = [area([['Theft', 2], ['Drugs', 1]]), area([['Drugs', 4]])];
	const layer = { features: areas.map((properties) => ({ properties })) } as Layer<'crime'>;
	assert.deepEqual(totals(layer), [['Drugs', 5], ['Theft', 2]]);
});

test('an area counts everything, or only the chosen color', () => {
	const place = area([['Theft', 5], ['Burglary', 2], ['Robbery', 1]]);
	assert.equal(count(place, ALL_CRIME), 8);
	assert.equal(count(place, 'crime-1'), 5);
	assert.equal(count(place, 'crime-8'), 3, 'two types share a color');
	assert.equal(count(place, 'crime-4'), 0);
});

test('only a crime color changes what the crime map shows', () => {
	assert.equal(crimeShown(null), ALL_CRIME);
	assert.equal(crimeShown('build-1'), ALL_CRIME);
	assert.equal(crimeShown('crime-1'), 'crime-1');
});

test('shades say which numbers they stand for, and get stronger', () => {
	assert.deepEqual(shades(ALL_CRIME).map(({ label }) => label), ['0', '1–4', '5–9', '10–19', '20+']);
	assert.deepEqual(shades('crime-1').map(({ label }) => label), ['0', '1', '2–4', '5–9', '10+']);
	const strengths = shades(ALL_CRIME).map(({ opacity }) => opacity);
	assert.deepEqual(strengths, strengths.toSorted());
	assert.deepEqual([0, 1, 4, 5, 39].map((n) => levelOf(n, ALL_CRIME)), [0, 1, 1, 2, 4]);
});
