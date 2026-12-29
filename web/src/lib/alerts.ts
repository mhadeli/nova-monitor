/** Weather alerts, live from the National Weather Service. */

import type { FeatureCollection, MultiPolygon, Polygon } from 'geojson';
import type { Alert, Layer } from './layers.ts';

type Area = Polygon | MultiPolygon;

/** The National Weather Service's own answer, turned into our weather layer. This mirrors nws.py and
 * weather_alerts.sql, which make the hourly copy for when the service can't be reached. */
export function liveAlerts(
	raw: FeatureCollection<Area | null>,
	counties: FeatureCollection<Area>,
	now: Date
): Layer<'weather'> {
	const features = raw.features.flatMap(({ geometry, properties: p }) => {
		// SAME codes are county codes with a digit in front
		const codes = p!.geocode.SAME.map((code: string) => code.slice(1));
		const areas = counties.features.filter(({ properties }) => codes.includes(properties!.GEOID));
		if (!areas.length || p!.messageType === 'Cancel') return [];
		const properties: Alert = {
			id: `nws:${p!.id}`,
			title: p!.event,
			severity: p!.severity.toLowerCase(),
			description: p!.description,
			instruction: p!.instruction,
			source_url: p!['@id'],
			observed_at: p!.sent,
			expires_at: p!.ends ?? p!.expires,
			area_names: areas.map(({ properties }) => properties!.NAME).sort()
		};
		// alerts issued by county have no shape of their own
		const shape: Area = geometry ?? {
			type: 'MultiPolygon',
			coordinates: areas.flatMap(({ geometry: area }) =>
				area.type === 'Polygon' ? [area.coordinates] : area.coordinates
			)
		};
		return [{ type: 'Feature' as const, geometry: shape, properties }];
	});
	const nws = {
		name: 'National Weather Service',
		url: 'https://www.weather.gov/lwx/',
		license: 'Public domain (US government)'
	};
	return {
		type: 'FeatureCollection',
		sources: { nws },
		updated_at: now.toISOString(),
		stale_after_minutes: 20,
		features
	};
}

/** Alerts end on time even if the source stops updating. */
export function current(layer: Layer<'weather'>, now: Date): Layer<'weather'> {
	const features = layer.features.filter(
		({ properties: p }) => !p.expires_at || Date.parse(p.expires_at) > now.getTime()
	);
	return { ...layer, features };
}
