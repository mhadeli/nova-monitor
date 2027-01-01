/** Downloads: the files our pipeline publishes, and the status of federal offices from its source. */

import { resolve } from '$app/paths';
import type { Key, Layer } from './layers.ts';

/** The address of a published file. The site may live in a folder, as it does on GitHub Pages. */
export const dataUrl = (path: string) => `${resolve('/')}data/${path}`;

async function get(url: string) {
	const response = await fetch(url, { cache: 'no-cache' });
	if (!response.ok) throw new Error(response.statusText);
	return response.json();
}

export const getLayer = (key: Key): Promise<Layer> => get(dataUrl(`live/${key}.geojson`));

/** Are federal offices in the Washington area open? Straight from the Office of Personnel Management,
 * because a closing is announced hours before it starts. */
export async function getOffices(): Promise<{ status: string; day: string }> {
	const { StatusSummary, AppliesTo } = await get('https://www.opm.gov/json/operatingstatus.json');
	return { status: StatusSummary, day: AppliesTo.split(',')[0] }; // "December 31, 2026"
}
