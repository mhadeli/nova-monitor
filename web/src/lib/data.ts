/** Downloads: the files our pipeline publishes. */

import { resolve } from '$app/paths';
import type { Key, Layer } from './layers.ts';

/** The address of a published file. The site may live in a folder, as it does on GitHub Pages. */
export const dataUrl = (path: string) => `${resolve('/')}data/${path}`;

export async function getLayer(key: Key): Promise<Layer> {
	const response = await fetch(dataUrl(`live/${key}.geojson`), { cache: 'no-cache' });
	if (!response.ok) throw new Error(response.statusText);
	return response.json();
}
