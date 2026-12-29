import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { current, liveAlerts } from './alerts.ts';
import type { Layer } from './layers.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia

const layer = {
	features: [
		{ properties: { expires_at: '2026-12-28T19:59:00Z' } },
		{ properties: { expires_at: '2026-12-28T21:00:00Z' } },
		{ properties: { expires_at: null } }
	]
} as Layer<'weather'>;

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
