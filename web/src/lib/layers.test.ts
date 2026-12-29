import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
	age,
	clock,
	current,
	dots,
	liveAlerts,
	movement,
	points,
	row,
	sorted,
	summary,
	totals,
	unwrap,
	type Item,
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
	assert.equal(summary('weather', empty, false, 'rent'), 'None in effect');
	assert.equal(summary('weather', empty, true, 'rent'), 'None were in effect at the last update');
});

test('plain dates do not shift by a day', () => {
	const homes = { ...layer, features: [{ properties: { month: '2026-11-30' } }] };
	const text = summary('homes', homes as unknown as Layer<'homes'>, false, 'rent');
	assert.equal(text, 'Rents, November 2026');
});

test('expired alerts are dropped even when the file is old', () => {
	assert.equal(current(layer, now).features.length, 2);
});

test('live alerts become the same layer as the hourly copy', () => {
	const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
	const raw = read('../../../tests/fixtures/nws.json');
	const counties = read('../../../data/areas.geojson');
	const [flood, wind, elsewhere] = raw.features;
	wind.properties.geocode.SAME = ['051013', '051001']; // Arlington, and a county outside the region
	elsewhere.properties.messageType = 'Cancel';
	elsewhere.properties.geocode.SAME = ['051013'];

	const { features } = liveAlerts(raw, counties, now);
	assert.deepEqual(
		features.map(({ properties: p }) => [p.title, p.severity, p.area_names]),
		[
			['Flood Warning', 'severe', ['Manassas city', 'Prince William County']],
			['Wind Advisory', 'moderate', ['Arlington County']]
		]
	);
	assert.equal(features[0].properties.expires_at, flood.properties.ends);
	assert.deepEqual(features[0].geometry, flood.geometry);
	assert.equal(features[1].geometry.type, 'MultiPolygon', "with no shape it gets its county's");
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
