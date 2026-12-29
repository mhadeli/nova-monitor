import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
	age,
	breakdown,
	clock,
	current,
	movement,
	points,
	sorted,
	summary,
	unwrap,
	type Layer,
	type Stream
} from './layers.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia
const layer = {
	updated_at: '2026-12-28T19:57:00Z',
	stale_after_minutes: 20,
	features: [
		{ properties: { expires_at: '2026-12-28T19:59:00Z' } },
		{ properties: { expires_at: '2026-12-28T21:00:00Z' } },
		{ properties: { expires_at: null } }
	]
} as Layer<'weather'>;

test('a layer says how old it is, then that it is stale', () => {
	assert.deepEqual(age(layer, now), { stale: false, label: '3 min ago' });
	const later = new Date('2026-12-28T20:17:00Z');
	assert.deepEqual(age(layer, later), { stale: true, label: 'Not updated since 2:57 PM' });
});

test('slow layers count hours and days', () => {
	const slow = { ...layer, stale_after_minutes: 99_999 };
	assert.equal(age(slow, new Date('2026-12-28T21:00:00Z')).label, '1 hour ago');
	assert.equal(age(slow, new Date('2026-12-31T20:00:00Z')).label, '3 days ago');
});

test('an old, empty alert file does not claim that all is clear', () => {
	const empty = { ...layer, features: [] };
	assert.equal(summary('weather', empty, false), 'None in effect');
	assert.equal(summary('weather', empty, true), 'None were in effect at the last update');
});

test('plain dates do not shift by a day', () => {
	const homes = { ...layer, features: [{ properties: { month: '2026-11-30' } }] };
	assert.equal(summary('homes', homes as unknown as Layer<'homes'>, false), 'November 2026');
});

test('expired alerts are dropped even when the file is old', () => {
	assert.equal(current(layer, now).features.length, 2);
});

test('times are in Virginia and name the day when it is not today', () => {
	assert.equal(clock('2026-12-29T03:30:00Z', now), '10:30 PM');
	assert.equal(clock('2026-12-29T12:30:00Z', now), 'Tue 7:30 AM');
	assert.equal(clock('2026-07-16T13:45:00Z', now), 'Jul 16 9:45 AM');
});

test('hard-wrapped text keeps its paragraphs and bullets', () => {
	assert.equal(unwrap('one\ntwo\n\nthree\n  - four\n'), 'one two\n\nthree\n  - four');
});

const creek = (name: string, trend: number[]) =>
	({ name, unit: 'ft', value: trend.at(-1), trend, trend_from: '2026-12-28T17:15:00Z' }) as Stream;

test('creeks say how far they moved and since when', () => {
	assert.equal(movement(creek('a', [3, 4, 3.5]), now), 'Up 0.50 ft since 12:15 PM');
	assert.equal(movement(creek('a', [3.5, 3]), now), 'Down 0.50 ft since 12:15 PM');
	assert.equal(movement(creek('a', [3, 3.04]), now), 'Steady since 12:15 PM');
	assert.equal(movement(creek('a', [3]), now), '', 'one reading is not a trend');
});

test('the fastest rising creek and the most severe alert come first', () => {
	const names = (key: 'streams' | 'weather', properties: object[]) =>
		sorted({ features: properties.map((p) => ({ properties: p })) } as Layer, key).map(
			({ properties: p }) => ('title' in p ? p.title : p.name)
		);
	const creeks = [creek('falling', [5, 2]), creek('flat', [9, 9]), creek('rising', [1, 2])];
	assert.deepEqual(names('streams', creeks), ['rising', 'flat', 'falling']);
	const alerts = [
		{ title: 'Advisory', severity: 'minor' },
		{ title: 'Warning', severity: 'severe' }
	];
	assert.deepEqual(names('weather', alerts), ['Warning', 'Advisory']);
});

test('crime totals add up across ZIP codes, largest first', () => {
	const by_type = [
		[['Theft', 2], ['Drugs', 1]],
		[['Drugs', 4]]
	];
	const crime = { features: by_type.map((b) => ({ properties: { by_type: b } })) };
	const totals = breakdown('crime', crime as unknown as Layer).map((b) => [b.label, b.count]);
	assert.deepEqual(totals, [['Drugs', 5], ['Theft', 2]]);
});

test('trend lines go up when values do, and stay flat when they do not', () => {
	assert.equal(points([1, 2], 10, 20), '0.0,20.0 10.0,0.0');
	assert.equal(points([0, 0], 10, 20), '0.0,10.0 10.0,10.0');
});
