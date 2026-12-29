import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ago, clock, unwrap } from './format.ts';

const now = new Date('2026-12-28T20:00:00Z'); // 3:00 PM in Virginia

test('ages count minutes, then hours, then days', () => {
	assert.equal(ago('2026-12-28T19:59:30Z', now), 'Just now');
	assert.equal(ago('2026-12-28T19:01:00Z', now), '59 min ago');
	assert.equal(ago('2026-12-28T18:59:00Z', now), '1 hour ago');
	assert.equal(ago('2026-12-25T20:00:00Z', now), '3 days ago');
});

test('times are in Virginia and name the day when it is not today', () => {
	assert.equal(clock('2026-12-29T03:30:00Z', now), '10:30 PM');
	assert.equal(clock('2026-12-29T12:30:00Z', now), 'Tue 7:30 AM');
	assert.equal(clock('2026-07-16T13:45:00Z', now), 'Jul 16 9:45 AM');
});

test('hard-wrapped text keeps its paragraphs and bullets', () => {
	assert.equal(unwrap('one\ntwo\n\nthree\n  - four\n'), 'one two\n\nthree\n  - four');
});
