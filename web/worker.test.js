import assert from 'node:assert/strict';
import { test } from 'node:test';
import worker from './worker.js';

/** A bucket that holds the same 10 bytes under every name, and notes what it was asked for. */
const ask = async (path, headers = {}) => {
	const opened = [];
	const get = async (key, { range, onlyIf }) => {
		opened.push(key);
		const [, from, to] = range.get('range')?.match(/(\d+)-(\d+)/) ?? [];
		return {
			size: 10,
			httpEtag: '"v1"',
			range: from && { offset: +from, length: to - from + 1 },
			body: onlyIf.get('if-none-match') === '"v1"' ? undefined : 'x'
		};
	};
	const request = new Request(`https://e.com${path}`, { headers });
	return { response: await worker.fetch(request, { BUCKET: { get } }), opened };
};

test('only /data/ is served, never the saved database', async () => {
	for (const path of ['/state/raw.dump', '/data/../state/raw.dump', '/data/%2e%2e/state/raw.dump']) {
		const { response, opened } = await ask(path);
		assert.equal(response.status, 404);
		assert.deepEqual(opened, []);
	}
	assert.deepEqual((await ask('/data/live/news.geojson')).opened, ['data/live/news.geojson']);
});

test('the map gets the piece it asks for, and unchanged files are not sent again', async () => {
	const { response } = await ask('/data/basemap.pmtiles', { range: 'bytes=2-5' });
	assert.equal(response.status, 206);
	assert.equal(response.headers.get('content-range'), 'bytes 2-5/10');
	const again = await ask('/data/live/news.geojson', { 'if-none-match': '"v1"' });
	assert.equal(again.response.status, 304);
});
