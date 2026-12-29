/** Serves /data/ from the storage bucket: the live files, and the base map a piece at a time.
 * The bucket also holds the pipeline's saved database under state/, which this never serves. */
export default {
	async fetch(request, env) {
		const key = new URL(request.url).pathname.slice(1);
		if (!key.startsWith('data/')) return new Response('Not found', { status: 404 });
		if (request.method !== 'GET') return new Response('Not allowed', { status: 405 });

		const { headers: asked } = request;
		const file = await env.BUCKET.get(key, { range: asked, onlyIf: asked });
		if (!file) return new Response('Not found', { status: 404 });

		const live = key.endsWith('json');
		const headers = new Headers({
			'content-type': live ? 'application/json' : 'application/octet-stream',
			'cache-control': live ? 'no-cache' : 'public, max-age=86400',
			'accept-ranges': 'bytes',
			etag: file.httpEtag
		});
		if (!file.body) return new Response(null, { status: 304, headers }); // the visitor has it
		if (!asked.has('range')) return new Response(file.body, { headers });
		const { offset = 0, length = file.size - offset } = file.range;
		headers.set('content-range', `bytes ${offset}-${offset + length - 1}/${file.size}`);
		return new Response(file.body, { status: 206, headers });
	}
};
