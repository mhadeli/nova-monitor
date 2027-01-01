/** Everything MapLibre draws, from the bottom up: base map, areas, dots, names. */

import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
import type { Geometry } from 'geojson';
import type { ExpressionSpecification as Expression, StyleSpecification } from 'maplibre-gl';
import { CRIMES, dots } from './crime.ts';
import { dataUrl } from './data.ts';
import { BUILDS, MEASURES, type Key, type Layers, type Measure } from './layers.ts';

/** The layers a click can hit, from the top down: points, then the areas under them. */
export const POINTS: Key[] = ['development', 'crime'];
export const AREAS: Key[] = ['homes'];
export const CLICKABLE = [...POINTS, ...AREAS];

// shortcut: map label fonts and icons load from Protomaps' site, copy them to ours if it proves slow
const ASSETS = 'https://protomaps.github.io/basemaps-assets';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

// Our layers carry the color, so the map under them is nearly white or nearly black. The names are
// stronger than the themes' own, which are too faint once a layer is under them. Wide maps reach past
// the edge of our base map file, so the background looks like land.
const light = namedFlavor('white');
const dark = namedFlavor('dark');
const FLAVORS = {
	white: { ...light, water: '#d5e4ec', city_label: '#33393c', subplace_label: '#5a6266' },
	dark: { ...dark, background: dark.earth, city_label: '#d3d8da', subplace_label: '#a3acb0' }
};

export interface MapContent {
	/** the layers to draw */
	layers: Layers;
	measure: Measure;
	dark: boolean;
	/** the color chosen in a legend. Everything in another color fades. */
	highlight: string | null;
}

export function mapStyle(
	{ layers, measure, dark, highlight }: MapContent,
	/** the shape of the item whose pop-up is open */
	open: Geometry | undefined,
	/** turns the name of a token in tokens.css into its color */
	color: (token: string) => string
): StyleSpecification {
	const theme = dark ? 'dark' : 'white';
	const base = basemap('basemap', FLAVORS[theme], { lang: 'en' }).filter(({ id }) => id !== 'pois');
	const roads = base.findIndex(({ id }) => id.startsWith('roads_tunnels'));
	const labels = base.findIndex(({ type }) => type === 'symbol');

	// Each thing on the map knows the token of its color, which is also how a legend names it.
	const [lowest, ...steps] = MEASURES[measure].steps;
	const homeToken = [
		'step',
		['get', measure],
		lowest.color,
		...steps.flatMap((step) => [step.from, step.color])
	] as unknown as Expression;
	const crimeToken: Expression = ['get', 'color'];
	const buildToken: Expression = [
		'case',
		['==', ['get', 'kind'], 'Data center'],
		BUILDS[1].color,
		BUILDS[0].color
	];
	const paint = (token: Expression, tokens: { color: string }[]) =>
		[
			'match',
			token,
			...tokens.flatMap((item) => [item.color, color(item.color)]),
			color('ink')
		] as unknown as Expression;
	/** one value as usual, another for what is highlighted, and another for everything else */
	const stress = (token: Expression, usual: number, strong: number, faint: number) =>
		highlight
			? (['case', ['==', token, highlight], strong, faint] as unknown as Expression)
			: usual;
	const dotSize = stress(crimeToken, 1, 1.5, 0.8);
	// up close a dot would point at a street, so it fades out first
	const dotOpacity: Expression = [
		'interpolate',
		['linear'],
		['zoom'],
		13,
		stress(crimeToken, 1, 1, 0.12),
		14,
		0
	];

	return {
		version: 8,
		glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
		sprite: `${ASSETS}/sprites/v4/${theme}`,
		sources: {
			basemap: {
				type: 'vector',
				url: `pmtiles://${location.origin}${dataUrl('basemap.pmtiles')}`,
				attribution:
					'<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>'
			},
			areas: { type: 'geojson', data: dataUrl('areas.geojson') },
			homes: { type: 'geojson', data: layers.homes ?? EMPTY },
			crime: { type: 'geojson', data: layers.crime ? dots(layers.crime) : EMPTY },
			development: { type: 'geojson', data: layers.development ?? EMPTY },
			open: {
				type: 'geojson',
				data: open ? { type: 'Feature', geometry: open, properties: {} } : EMPTY
			}
		},
		layers: [
			...base.slice(0, roads),
			{
				id: 'homes',
				type: 'fill',
				source: 'homes',
				paint: {
					'fill-color': paint(homeToken, [lowest, ...steps]),
					'fill-opacity': stress(homeToken, 0.5, 0.8, 0.1), // .step in LayerList.svelte matches it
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
				id: 'open',
				type: 'fill',
				source: 'open',
				paint: { 'fill-color': color('accent'), 'fill-opacity': 0.2 }
			},
			{
				id: 'open-outline',
				type: 'line',
				source: 'open',
				paint: { 'line-color': color('accent'), 'line-width': 3 }
			},
			{
				id: 'crime',
				type: 'circle',
				source: 'crime',
				maxzoom: 14,
				paint: {
					'circle-color': paint(crimeToken, CRIMES),
					'circle-radius': [
						'interpolate',
						['linear'],
						['zoom'],
						8,
						['*', 1.8, dotSize],
						10,
						['*', 3.2, dotSize],
						13,
						['*', 6, dotSize]
					],
					'circle-opacity': dotOpacity,
					'circle-stroke-color': color('paper'),
					'circle-stroke-width': 0.75,
					'circle-stroke-opacity': dotOpacity
				}
			},
			{
				id: 'development',
				type: 'circle',
				source: 'development',
				paint: {
					'circle-radius': 5,
					'circle-color': color('paper'),
					'circle-opacity': stress(buildToken, 1, 1, 0.15),
					'circle-stroke-color': paint(buildToken, BUILDS),
					'circle-stroke-width': 3,
					'circle-stroke-opacity': stress(buildToken, 1, 1, 0.15)
				}
			},
			...base.slice(labels), // over the dots, which are never exact enough to hide a name
			{
				id: 'open-point',
				type: 'circle',
				source: 'open',
				filter: ['==', ['geometry-type'], 'Point'],
				paint: {
					'circle-radius': 12,
					'circle-opacity': 0,
					'circle-stroke-color': color('accent'),
					'circle-stroke-width': 3
				}
			}
		]
	};
}
