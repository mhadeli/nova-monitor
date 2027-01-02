import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, hint, points, row, sorted, summary } from './describe.ts';
import type { Item, Layer } from './layers.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia
const layer = {
	updated_at: '2026-12-28T19:57:00Z',
	stale_after_minutes: 20,
	features: []
} as unknown as Layer;

test('a layer says how old it is, then that it is stale', () => {
	assert.deepEqual(age(layer, now), { stale: false, label: '3 min ago' });
	const later = new Date('2026-12-28T20:17:00Z');
	assert.deepEqual(age(layer, later), { stale: true, label: 'Not updated since 2:57 PM' });
});

test('plain dates do not shift by a day', () => {
	const homes = { ...layer, features: [{ properties: { month: '2026-11-30' } }] };
	const text = summary('homes', homes as unknown as Layer<'homes'>, 'rent');
	assert.equal(text, 'Rents, November 2026');
});

test('the newest story comes first, and places are by name', () => {
	const names = (key: 'news' | 'homes', properties: object[]) =>
		sorted({ features: properties.map((p) => ({ properties: p })) } as Layer, key).map(
			({ properties: p }) => ('title' in p ? p.title : p.name)
		);
	const stories = [
		{ title: 'Old', observed_at: '2026-12-27T00:00:00Z' },
		{ title: 'New', observed_at: '2026-12-28T00:00:00Z' }
	];
	assert.deepEqual(names('news', stories), ['New', 'Old']);
	assert.deepEqual(names('homes', [{ name: '22152' }, { name: '20105' }]), ['20105', '22152']);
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

test('homes for sale say how many, for how much and how long', () => {
	const home = { name: '22152', for_sale: 1, asking_price: 499_720, days_on_market: 38 };
	const line = row({ key: 'homes', properties: home } as Item, now, 'for_sale');
	assert.deepEqual([line.value, line.note], ['1 home', 'Asking $499,720 · 38 days on the market']);
});

test('population always says which years it is for', () => {
	const properties = { name: '22003 Annandale', years: '2020–2024', population: 57_755, margin: 2242 };
	const line = row({ key: 'population', properties } as Item, now, 'rent');
	assert.deepEqual([line.value, line.note], ['57,755 people', 'Average of 2020–2024']);
	const people = { ...layer, features: [{ properties }] } as unknown as Layer;
	assert.match(summary('population', people, 'rent'), /average of 2020–2024/);
});

test('the label at the mouse follows the type of crime on the map', () => {
	const item = {
		key: 'crime',
		properties: { name: '22003 Annandale', reports: 26, by_type: [['Theft', 13], ['Drugs', 13]] }
	} as Item;
	const text = (highlight: string | null) => hint(item, new Date(), 'home_value', highlight);
	assert.deepEqual(text(null), ['22003 Annandale', '26 reports']);
	assert.deepEqual(text('crime-1'), ['22003 Annandale', 'Theft: 13 of 26 reports']);
});

test('the newest zoning case comes first, and data centers follow', () => {
	const projects = [
		{ title: 'B center', planned: 2, as_of: '2026-09-01' },
		{ title: 'Old case', planned: null, as_of: '2026-02-01' },
		{ title: 'A center', planned: 1, as_of: '2026-09-01' },
		{ title: 'New case', planned: null, as_of: '2026-12-01' }
	];
	const layer = { features: projects.map((properties) => ({ properties })) } as unknown as Layer;
	assert.deepEqual(
		sorted(layer, 'development').map(({ properties }) => 'title' in properties && properties.title),
		['New case', 'Old case', 'A center', 'B center']
	);
});

test('trend lines go up when values do, and stay flat when they do not', () => {
	assert.equal(points([1, 2], 10, 20), '0.0,20.0 10.0,0.0');
	assert.equal(points([0, 0], 10, 20), '0.0,10.0 10.0,10.0');
});
