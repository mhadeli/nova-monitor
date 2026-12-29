/** Downloads: the files our pipeline publishes, and weather alerts straight from their source. */

import { resolve } from '$app/paths';
import { liveAlerts } from './alerts.ts';
import type { Key, Layer } from './layers.ts';

// Straight from the National Weather Service, because a flood warning can't wait for our hourly copy.
const ALERTS = 'https://api.weather.gov/alerts/active?area=VA&status=actual';

/** The address of a published file. The site may live in a folder, as it does on GitHub Pages. */
export const dataUrl = (path: string) => `${resolve('/')}data/${path}`;

async function get(url: string) {
	const response = await fetch(url, { cache: 'no-cache' });
	if (!response.ok) throw new Error(response.statusText);
	return response.json();
}

async function getAlerts() {
	const [raw, counties] = await Promise.all([get(ALERTS), get(dataUrl('areas.geojson'))]);
	return liveAlerts(raw, counties, new Date());
}

export async function getLayer(key: Key): Promise<Layer> {
	const copy = () => get(dataUrl(`live/${key}.geojson`));
	return key === 'weather' ? getAlerts().catch(copy) : copy();
}
