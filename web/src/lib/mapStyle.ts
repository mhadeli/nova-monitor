/** Everything MapLibre draws, from the bottom up: base map, areas, points, names, numbers. */

import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
import type { Geometry } from 'geojson';
import type { ExpressionSpecification as Expression, StyleSpecification } from 'maplibre-gl';
import { count, COUNTED, crimeShown, levelOf, shades } from './crime.ts';
import { dataUrl } from './data.ts';
import { AREAS, BUILDS, MEASURES, RESIDENTS, type Key, type Layers, type Measure } from './layers.ts';

/** The layers a click can hit, from the top down: points, then the areas under them. */
export const POINTS: Key[] = ['development'];
export const CLICKABLE = [...POINTS, ...AREAS];

// shortcut: map label fonts and icons load from Protomaps' site, copy them to ours if it proves slow
const ASSETS = 'https://protomaps.github.io/basemaps-assets';
const EMPTY = { type: 'FeatureCollection' as const, features: [] };

// Our layers carry the color, so the map under them is quiet: pale gray or nearly black. Land, roads,
// state lines and names are still stronger than the themes' own, or the places around us look empty.
const light = namedFlavor('white');
const dark = namedFlavor('dark');
const FLAVORS = {
	white: {
		...light,
		background: '#f3f4f2',
		earth: '#f3f4f2',
		water: '#cbdde7',
		park_a: '#e6ede3',
		park_b: '#e6ede3',
		wood_a: '#e9eee6',
		wood_b: '#e9eee6',
		scrub_a: '#edf0ea',
		scrub_b: '#edf0ea',
		hospital: '#eceeec',
		industrial: '#eceeec',
		school: '#eceeec',
		aerodrome: '#eceeec',
		military: '#eceeec',
		zoo: '#eceeec',
		buildings: '#e2e5e4',
		highway: '#a9b4b9', // the way people find their place, so stronger than the streets
		bridges_highway: '#a9b4b9',
		major: '#d8dddf',
		link: '#d8dddf',
		minor_a: '#e1e5e6',
		minor_b: '#e6e9e9',
		boundaries: '#7f898d',
		state_label: '#7c868a',
		city_label: '#33393c',
		subplace_label: '#5a6266',
		roads_label_major: '#737c80',
		roads_label_minor: '#8b9498'
	},
	dark: {
		...dark,
		background: dark.earth,
		highway: '#666e73',
		bridges_highway: '#666e73',
		boundaries: '#7b8496',
		state_label: '#7d868b',
		city_label: '#d3d8da',
		subplace_label: '#a3acb0'
	}
};

export interface MapContent {
	/** the layers to draw */
	layers: Layers;
	measure: Measure;
	dark: boolean;
	/** the color chosen in a legend. Everything in another color fades, and crime shows only that type. */
	highlight: string | null;
	/** the step of the crime legend that stands out, from 0 */
	level: number | null;
	/** the roads of the base map, with their names and signs */
	roads: boolean;
}

export function mapStyle(
	{ layers, measure, dark, highlight, level, roads }: MapContent,
	/** the shape of the item whose pop-up is open */
	open: Geometry | undefined,
	/** turns the name of a token in tokens.css into its color */
	color: (token: string) => string
): StyleSpecification {
	const theme = dark ? 'dark' : 'white';
	const base = basemap('basemap', FLAVORS[theme], { lang: 'en' }).filter(({ id }) => id !== 'pois');
	// state lines heavier than county lines
	const lines = base.find(({ id }) => id === 'boundaries');
	if (lines?.type === 'line') {
		lines.paint = { ...lines.paint, 'line-width': ['case', ['<=', ['get', 'kind_detail'], 4], 1.25, 0.4] };
	}
	if (!roads) {
		for (const layer of base) {
			// the theme calls these roads too
			if (/^roads_(?!rail|runway|taxiway|pier)/.test(layer.id)) {
				Object.assign(layer, { layout: { ...layer.layout, visibility: 'none' } });
			}
		}
	}
	const firstRoad = base.findIndex(({ id }) => id.startsWith('roads_tunnels'));
	const labels = base.findIndex(({ type }) => type === 'symbol');

	// Each thing on the map knows the token of its color, which is also how a legend names it.
	const shaded = [
		{ id: 'homes', value: measure, steps: MEASURES[measure].steps },
		{ id: 'population', value: 'population', steps: RESIDENTS }
	].map(({ id, value, steps: [lowest, ...steps] }) => ({
		id,
		tokens: [lowest, ...steps],
		token: [
			'step',
			['get', value],
			lowest.color,
			...steps.flatMap((step) => [step.from, step.color])
		] as unknown as Expression
	}));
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
	const crime = crimeShown(highlight);
	/** one value as usual, another for what is highlighted, and another for everything else */
	const stress = (token: Expression, usual: number, strong: number, faint: number) =>
		highlight && highlight !== crime // a type of crime is a choice within its own layer
			? (['case', ['==', token, highlight], strong, faint] as unknown as Expression)
			: usual;
	const quiet = highlight && highlight !== crime ? 0.3 : 1;
	// Homes and population need the same areas for their own color, so then crime is a badge on each
	const badges = Boolean(layers.homes || layers.population);
	const crimes = (layers.crime?.features ?? []).map((f) => ({ ...f, n: count(f.properties, crime) }));
	/** a value for each shade */
	const byCount = <T>(value: (opacity: number, i: number) => T) =>
		[
			'step',
			['get', 'n'],
			...shades(crime).flatMap(({ from, opacity }, i) => (i ? [from, value(opacity, i)] : [value(opacity, i)]))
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
			population: { type: 'geojson', promoteId: 'id', data: layers.population ?? EMPTY },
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
						.filter(({ n }) => (level === null ? n : levelOf(n, crime) === level))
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
			...base.slice(0, firstRoad),
			...shaded.map(({ id, token, tokens }) => ({
				id,
				type: 'fill' as const,
				source: id,
				paint: {
					'fill-color': paint(token, tokens),
					'fill-opacity': stress(token, 0.5, 0.8, 0.1), // .step in LayerList.svelte matches it
					'fill-outline-color': color('paper')
				}
			})),
			{
				id: 'crime',
				type: 'fill',
				source: 'crime',
				paint: {
					'fill-color': byCount((_, i) => color(i ? crime : 'ink-soft')),
					'fill-opacity': byCount((opacity, i) => {
						if (badges) return 0;
						if (level === null) return opacity * quiet;
						return level === i ? Math.max(opacity, 0.3) : opacity * 0.15;
					}),
					'fill-antialias': false
				}
			},
			{
				id: 'crime-border', // the palest areas need it to stand out from the base map
				type: 'line',
				source: 'crime',
				paint: {
					'line-color': byCount((_, i) => color(level === i ? 'ink' : i ? crime : 'ink-soft')),
					'line-width': byCount((_, i) => (level === i ? 1.5 : 0.75)),
					'line-opacity': byCount((_, i) => {
						if (level === i) return 1;
						if (badges) return 0;
						return (i ? 0.9 : 0.4) * (level === null ? quiet : 0.3);
					})
				}
			},
			{
				id: 'crime-none',
				type: 'fill',
				source: 'areas',
				filter: ['!', ['in', ['get', 'GEOID'], ['literal', COUNTED]]],
				layout: { visibility: layers.crime && !badges ? 'visible' : 'none' },
				paint: { 'fill-pattern': `hatch ${theme}`, 'fill-opacity': 0.5 }
			},
			...base.slice(firstRoad, labels),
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
					// drawn by Map.svelte
					...(badges && { 'icon-image': byCount((opacity) => `badge ${crime} ${opacity} ${theme}`) }),
					// up close there is room for the name too
					'text-field': badges
						? ['to-string', ['get', 'n']]
						: [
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
					'text-size': badges
						? 12
						: [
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
					'text-color': byCount((_, i) => color(dark && i === 4 ? 'paper' : 'ink')),
					'text-halo-color': byCount((_, i) => color(dark && i === 4 ? crime : 'paper')),
					'text-halo-width': badges ? 0 : 1.5,
					'text-opacity': quiet,
					'icon-opacity': quiet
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
