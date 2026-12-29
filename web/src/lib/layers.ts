import type { FeatureCollection, Geometry } from 'geojson';

interface Published<Properties> extends FeatureCollection<Geometry, Properties> {
	source: { name: string; url: string; license: string };
	updated_at: string;
	stale_after_minutes: number;
}

export interface Alert {
	id: string;
	title: string;
	severity: 'extreme' | 'severe' | 'moderate' | 'minor' | 'unknown';
	headline: string | null;
	description: string | null;
	instruction: string | null;
	source_url: string;
	observed_at: string;
	expires_at: string | null;
	area_names: string[];
}

export interface Stream {
	id: string;
	name: string;
	area_name: string;
	value: number;
	unit: string;
	observed_at: string;
	source_url: string;
}

export type AlertLayer = Published<Alert>;
export type StreamLayer = Published<Stream>;

const MINUTE = 60_000;

export function age(layer: Published<unknown>, now: Date): { stale: boolean; label: string } {
	const minutes = Math.floor((now.getTime() - Date.parse(layer.updated_at)) / MINUTE);
	if (minutes >= layer.stale_after_minutes) {
		return { stale: true, label: `Not updated since ${clock(layer.updated_at, now)}` };
	}
	return { stale: false, label: minutes < 1 ? 'Updated just now' : `Updated ${minutes} min ago` };
}

/** Alerts end on time even if the source stops updating. */
export function current(layer: AlertLayer, now: Date): AlertLayer {
	const features = layer.features.filter(
		({ properties: p }) => !p.expires_at || Date.parse(p.expires_at) > now.getTime()
	);
	return { ...layer, features };
}

/** "2:10 PM", or "Mon 2:10 PM" on another day. Always Northern Virginia time. */
export function clock(iso: string, now: Date): string {
	const format = (date: Date, options: Intl.DateTimeFormatOptions) =>
		date.toLocaleString('en-US', { timeZone: 'America/New_York', ...options });
	const date = new Date(iso);
	const time = format(date, { hour: 'numeric', minute: '2-digit' });
	if (format(date, { dateStyle: 'short' }) === format(now, { dateStyle: 'short' })) return time;
	const withinWeek = Math.abs(date.getTime() - now.getTime()) < 6 * 24 * 60 * MINUTE;
	const day = withinWeek ? { weekday: 'short' } : { month: 'short', day: 'numeric' };
	return `${format(date, day as Intl.DateTimeFormatOptions)} ${time}`;
}

/** The weather service wraps its text at 69 characters. Keep only paragraphs and bullets. */
export function unwrap(text: string): string {
	return text.replace(/([^\n])\n(?!\n|\s*[-*] )/g, '$1 ').trim();
}
