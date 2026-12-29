import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, movement, points, row, sorted, summary } from './describe.ts';
import type { Item, Layer, Stream } from './layers.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia
const layer = {
	updated_at: '2026-12-28T19:57:00Z',
	stale_after_minutes: 20,
	features: []
} as unknown as Layer<'weather'>;

test('a layer says how old it is, then that it is stale', () => {
	assert.deepEqual(age(layer, now), { stale: false, label: '3 min ago' });
	const later = new Date('2026-12-28T20:17:00Z');
	assert.deepEqual(age(layer, later), { stale: true, label: 'Not updated since 2:57 PM' });
});

test('an old, empty alert file does not claim that all is clear', () => {
	assert.equal(summary('weather', layer, false, 'rent'), 'None in effect');
	assert.equal(summary('weather', layer, true, 'rent'), 'None were in effect at the last update');
});

test('plain dates do not shift by a day', () => {
	const homes = { ...layer, features: [{ properties: { month: '2026-11-30' } }] };
	const text = summary('homes', homes as unknown as Layer<'homes'>, false, 'rent');
	assert.equal(text, 'Rents, November 2026');
});

const creek = (name: string, trend: number[]) =>
	({ name, unit: 'ft', value: trend.at(-1), trend, trend_from: '2026-12-28T17:15:00Z' }) as Stream;

test('creeks say how far they moved and since when', () => {
	assert.equal(movement(creek('a', [3, 4, 3.5]), now), 'Up 0.50 ft since 12:15 PM');
	assert.equal(movement(creek('a', [3.5, 3]), now), 'Down 0.50 ft since 12:15 PM');
	assert.equal(movement(creek('a', [3, 3.04]), now), 'Steady since 12:15 PM');
	assert.equal(movement(creek('a', [3]), now), '', 'one reading is not a trend');
});

test('the fastest rising creek, the most severe alert and the newest story come first', () => {
	const names = (key: 'streams' | 'weather' | 'news', properties: object[]) =>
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
	const stories = [
		{ title: 'Old', observed_at: '2026-12-27T00:00:00Z' },
		{ title: 'New', observed_at: '2026-12-28T00:00:00Z' }
	];
	assert.deepEqual(names('news', stories), ['New', 'Old']);
});

test('home lines show the value or the rent, and stories name their source', () => {
	const home = { name: '22152', home_value: 700_000, home_value_change: 1, rent: 2500, rent_change: -2 };
	const item = { key: 'homes', properties: home } as Item;
	assert.equal(row(item, now, 'home_value').value, '$700,000');
	assert.deepEqual(
		[row(item, now, 'rent').value, row(item, now, 'rent').note],
		['$2,500', '-2.0% in a year']
	);
	const story = { title: 'Hi', outlet: 'WTOP', source_url: 'https://e.com/', observed_at: '2026-12-28T18:00:00Z' };
	const line = row({ key: 'news', properties: story } as Item, now, 'rent');
	assert.deepEqual(line.source, { name: 'WTOP', url: 'https://e.com/' });
	assert.equal(line.note, 'WTOP · 2 hours ago');
});

test('trend lines go up when values do, and stay flat when they do not', () => {
	assert.equal(points([1, 2], 10, 20), '0.0,20.0 10.0,0.0');
	assert.equal(points([0, 0], 10, 20), '0.0,10.0 10.0,10.0');
});
