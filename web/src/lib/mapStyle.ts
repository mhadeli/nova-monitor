/** Everything MapLibre draws, from the bottom up: base map, areas, points, names, numbers. */

import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
import type { Geometry } from 'geojson';
import type { ExpressionSpecification as Expression, StyleSpecification } from 'maplibre-gl';
import { count, COUNTED, crimeShown, shades } from './crime.ts';
import { dataUrl } from './data.ts';
import { AREAS, BUILDS, MEASURES, type Key, type Layers, type Measure } from './layers.ts';

/** The layers a click can hit, from the top down: points, then the areas under them. */
export const POINTS: Key[] = ['development'];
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
	/** the color chosen in a legend. Everything in another color fades, and crime shows only that type. */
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
	const crime = crimeShown(highlight);
	const quiet = highlight && highlight !== crime ? 0.3 : 1;
	const crimes = (layers.crime?.features ?? []).map((f) => ({ ...f, n: count(f.properties, crime) }));
	/** a value for areas without reports, and one for each shade */
	const byCount = <T>(none: T, value: (shade: { opacity: number }, i: number) => T) =>
		[
			'step',
			['get', 'n'],
			none,
			...shades(crime).flatMap((shade, i) => [shade.from, value(shade, i)])
		] as unknown as Expression;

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
			homes: { type: 'geojson', promoteId: 'id', data: layers.homes ?? EMPTY },
			crime: {
				type: 'geojson',
				promoteId: 'id',
				data: {
					type: 'FeatureCollection',
					features: crimes.map(({ type, geometry, properties: { id }, n }) => ({
						type,
						geometry,
						properties: { id, n }
					}))
				}
			},
			'crime-numbers': {
				type: 'geojson',
				data: {
					type: 'FeatureCollection',
					features: crimes
						.filter(({ n }) => n)
						.map(({ type, properties: { center, name }, n }) => ({
							type,
							geometry: { type: 'Point', coordinates: center },
							properties: { n, name }
						}))
				}
			},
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
			{
				id: 'crime',
				type: 'fill',
				source: 'crime',
				paint: {
					'fill-color': color(crime),
					'fill-opacity': byCount(0, ({ opacity }) => opacity * quiet),
					'fill-antialias': false
				}
			},
			{
				id: 'crime-border', // the palest areas need it to stand out from the base map
				type: 'line',
				source: 'crime',
				paint: {
					'line-color': color(crime),
					'line-width': 0.75,
					'line-opacity': byCount(0, () => 0.9 * quiet)
				}
			},
			{
				id: 'crime-none',
				type: 'fill',
				source: 'areas',
				filter: ['!', ['in', ['get', 'GEOID'], ['literal', COUNTED]]],
				layout: { visibility: layers.crime ? 'visible' : 'none' },
				paint: { 'fill-pattern': `hatch-${theme}`, 'fill-opacity': 0.5 }
			},
			...base.slice(roads, labels),
			{
				id: 'areas',
				type: 'line',
				source: 'areas',
				paint: { 'line-color': color('ink'), 'line-width': 1.5, 'line-opacity': 0.55 }
			},
			...AREAS.map((source) => ({
				id: `${source}-hover`,
				type: 'line' as const,
				source,
				paint: {
					'line-color': color('ink'),
					'line-width': 2,
					'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0] as unknown as Expression
				}
			})),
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
				paint: { 'line-color': color('ink'), 'line-width': 3 }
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
			...base.slice(labels),
			{
				id: 'crime-number',
				type: 'symbol',
				source: 'crime-numbers',
				layout: {
					// up close there is room for the name too
					'text-field': [
						'step',
						['zoom'],
						['to-string', ['get', 'n']],
						11,
						[
							'format',
							['to-string', ['get', 'n']],
							{},
							['concat', '\n', ['get', 'name']],
							{ 'font-scale': 0.6 }
						]
					],
					'text-font': ['Noto Sans Medium'],
					// a larger number is written larger, and wins where there is no room for both
					'text-size': [
						'interpolate',
						['linear'],
						['zoom'],
						8,
						['interpolate', ['linear'], ['get', 'n'], 1, 10, 30, 14],
						12,
						['interpolate', ['linear'], ['get', 'n'], 1, 16, 30, 26]
					],
					'symbol-sort-key': ['-', ['get', 'n']],
					'text-padding': 1
				},
				paint: {
					// in the dark theme the top step is bright, so there the two colors change places
					'text-color': byCount(color('ink'), (_, i) => color(dark && i === 3 ? 'paper' : 'ink')),
					'text-halo-color': byCount(color('paper'), (_, i) => color(dark && i === 3 ? crime : 'paper')),
					'text-halo-width': 1.5,
					'text-opacity': quiet
				}
			},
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
