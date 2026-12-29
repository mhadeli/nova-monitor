import assert from 'node:assert/strict';
import { test } from 'node:test';
import { age, clock, current, unwrap, type AlertLayer } from './layers.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia
const layer = {
	updated_at: '2026-12-28T19:57:00Z',
	stale_after_minutes: 20,
	features: [
		{ properties: { expires_at: '2026-12-28T19:59:00Z' } },
		{ properties: { expires_at: '2026-12-28T21:00:00Z' } },
		{ properties: { expires_at: null } }
	]
} as AlertLayer;

test('a layer says how old it is, then that it is stale', () => {
	assert.deepEqual(age(layer, now), { stale: false, label: 'Updated 3 min ago' });
	const later = new Date('2026-12-28T20:17:00Z');
	assert.deepEqual(age(layer, later), { stale: true, label: 'Not updated since 2:57 PM' });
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
