import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, clock, current, summary, unwrap, type Layer } from './layers.ts';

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
	assert.deepEqual(age(layer, now), { stale: false, label: 'Updated 3 min ago' });
	const later = new Date('2026-12-28T20:17:00Z');
	assert.deepEqual(age(layer, later), { stale: true, label: 'Not updated since 2:57 PM' });
});

test('slow layers count hours and days', () => {
	const slow = { ...layer, stale_after_minutes: 99_999 };
	assert.equal(age(slow, new Date('2026-12-28T21:00:00Z')).label, 'Updated 1 hour ago');
	assert.equal(age(slow, new Date('2026-12-31T20:00:00Z')).label, 'Updated 3 days ago');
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
