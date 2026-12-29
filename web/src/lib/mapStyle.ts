/** Everything MapLibre draws, from the bottom up: base map, layers, labels, dots. */

import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
import type { Geometry } from 'geojson';
import type { ExpressionSpecification as Expression, StyleSpecification } from 'maplibre-gl';
import { dots, groupRadius } from './crime.ts';
import { dataUrl } from './data.ts';
import { MEASURES, SEVERITY, type Key, type Layers, type Measure } from './layers.ts';

/** The layers a click can hit, from the top down: points, then the areas under them. */
export const POINTS: Key[] = ['streams', 'crime'];
export const AREAS: Key[] = ['weather', 'homes'];
export const CLICKABLE = [...POINTS, ...AREAS];

// shortcut: map label fonts and icons load from Protomaps' site, copy them to ours if it proves slow
const ASSETS = 'https://protomaps.github.io/basemaps-assets';
// Straight from the National Weather Service, because a copy would always be behind.
const RADAR =
	'https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.3.0' +
	'&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true' +
	'&crs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

export interface MapContent {
	/** the layers to draw */
	layers: Layers;
	/** draw live rain over the map */
	radar: boolean;
	measure: Measure;
	now: Date;
}

export function mapStyle(
	{ layers, radar, measure, now }: MapContent,
	/** the item whose pop-up is open, drawn stronger */
	openId: string | undefined,
	/** the area of the news story that is open */
	story: Geometry | undefined,
	/** turns the name of a token in tokens.css into its color */
	color: (token: string) => string
): StyleSpecification {
	// the theme's own names are too faint once a layer is under them
	const flavor = { ...namedFlavor('dark'), city_label: '#d3d8da', subplace_label: '#a3acb0' };
	const base = basemap('basemap', flavor, { lang: 'en' }).filter(({ id }) => id !== 'pois');
	const roads = base.findIndex(({ id }) => id.startsWith('roads_tunnels'));
	const labels = base.findIndex(({ type }) => type === 'symbol');

	const severity: Expression = [
		'match',
		['get', 'severity'],
		...Object.entries(SEVERITY).flatMap(([name, token]) => [name, color(token)]),
		color('notice')
	] as unknown as Expression;
	const [lowest, ...steps] = MEASURES[measure].steps;
	const value: Expression = [
		'step',
		['get', measure],
		color(lowest.color),
		...steps.flatMap((step) => [step.from, color(step.color)])
	] as unknown as Expression;
	// a crime group and the glow behind it grow together
	const grow = (size: number | Expression): Expression => [
		'interpolate',
		['linear'],
		['zoom'],
		8,
		['*', 0.55, size],
		10,
		['*', 0.85, size],
		13,
		['*', 1.6, size]
	];
	const isOpen = (yes: number, no: number | Expression): Expression => [
		'case',
		['==', ['get', 'id'], openId ?? ''],
		yes,
		no
	];

	return {
		version: 8,
		glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
		sprite: `${ASSETS}/sprites/v4/dark`,
		sources: {
			basemap: {
				type: 'vector',
				url: `pmtiles://${location.origin}${dataUrl('basemap.pmtiles')}`,
				attribution:
					'<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>'
			},
			radar: {
				type: 'raster',
				// a new address every 5 minutes, so the picture is fetched again
				tiles: [`${RADAR}&_=${Math.floor(now.getTime() / 300_000)}`],
				tileSize: 256,
				maxzoom: 9,
				attribution: 'Radar: <a href="https://radar.weather.gov">National Weather Service</a>'
			},
			areas: { type: 'geojson', data: dataUrl('areas.geojson') },
			dots: { type: 'geojson', data: layers.crime ? dots(layers.crime) : EMPTY },
			story: {
				type: 'geojson',
				data: story ? { type: 'Feature', geometry: story, properties: {} } : EMPTY
			},
			...Object.fromEntries(
				CLICKABLE.map((key) => [key, { type: 'geojson', data: layers[key] ?? EMPTY }])
			)
		},
		layers: [
			...base.slice(0, roads),
			{
				id: 'homes',
				type: 'fill',
				source: 'homes',
				paint: {
					'fill-color': value,
					'fill-opacity': isOpen(0.85, 0.4), // light enough to read the place names
					'fill-outline-color': color('paper')
				}
			},
			...base.slice(roads, labels),
			{
				id: 'areas',
				type: 'line',
				source: 'areas',
				paint: { 'line-color': color('ink'), 'line-width': 1.5, 'line-opacity': 0.55 }
			},
			{
				id: 'radar',
				type: 'raster',
				source: 'radar',
				layout: { visibility: radar ? 'visible' : 'none' },
				paint: { 'raster-opacity': 0.6 }
			},
			{
				id: 'weather',
				type: 'fill',
				source: 'weather',
				paint: { 'fill-color': severity, 'fill-opacity': isOpen(0.4, 0.2) }
			},
			{
				id: 'weather-outline',
				type: 'line',
				source: 'weather',
				paint: { 'line-color': severity, 'line-width': isOpen(4, 2) }
			},
			{
				id: 'story',
				type: 'fill',
				source: 'story',
				paint: { 'fill-color': color('accent'), 'fill-opacity': 0.25 }
			},
			{
				id: 'story-outline',
				type: 'line',
				source: 'story',
				paint: { 'line-color': color('accent'), 'line-width': 4 }
			},
			...base.slice(labels),
			{
				id: 'crime',
				type: 'circle',
				source: 'crime',
				paint: {
					'circle-radius': grow([
						'interpolate',
						['linear'],
						['sqrt', ['get', 'reports']],
						0,
						14,
						10,
						14 + groupRadius(100)
					]),
					'circle-color': color('ink'),
					'circle-blur': 0.8,
					'circle-opacity': isOpen(0.7, 0.3)
				}
			},
			{
				id: 'dots',
				type: 'symbol',
				source: 'dots',
				layout: {
					'icon-image': ['get', 'color'],
					'icon-offset': ['get', 'offset'],
					'icon-size': grow(1),
					'icon-allow-overlap': true,
					'icon-ignore-placement': true
				}
			},
			{
				id: 'streams',
				type: 'circle',
				source: 'streams',
				paint: {
					'circle-radius': isOpen(8, 5),
					'circle-color': color('paper'),
					'circle-stroke-color': color('stream'),
					'circle-stroke-width': 3
				}
			}
		]
	};
}
