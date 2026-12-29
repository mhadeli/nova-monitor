<script lang="ts">
	import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
	import * as maplibre from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { Protocol } from 'pmtiles';
	import { onMount } from 'svelte';
	import type { AlertLayer, StreamLayer } from './layers.ts';

	let {
		alerts,
		streams,
		selected = $bindable()
	}: {
		alerts: AlertLayer | undefined;
		streams: StreamLayer | undefined;
		selected: string | null;
	} = $props();

	const REGION: maplibre.LngLatBoundsLike = [-77.97, 38.5, -77.03, 39.33];
	// shortcut: map label fonts and icons load from Protomaps' site, copy them to our storage when we deploy
	const ASSETS = 'https://protomaps.github.io/basemaps-assets';
	const EMPTY = { type: 'FeatureCollection' as const, features: [] };

	let container: HTMLDivElement;
	let map = $state.raw<maplibre.Map>();
	let dark = $state(false);
	let failed = $state(false);

	onMount(() => {
		const scheme = matchMedia('(prefers-color-scheme: dark)');
		const follow = () => (dark = scheme.matches);
		follow();
		scheme.addEventListener('change', follow);

		maplibre.setWorkerUrl(workerUrl);
		maplibre.addProtocol('pmtiles', new Protocol().tile);
		let created: maplibre.Map | undefined;
		try {
			created = new maplibre.Map({
				container,
				style: style(),
				bounds: REGION,
				fitBoundsOptions: { padding: edges() },
				minZoom: 7,
				maxZoom: 16,
				dragRotate: false,
				attributionControl: { compact: false }
			});
			created.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
			created.on('click', (event) => (selected = at(event.point)));
			created.on('mousemove', (event) => {
				created!.getCanvas().style.cursor = at(event.point) ? 'pointer' : '';
			});
			created.once('style.load', () => (map = created));
		} catch {
			failed = true; // no WebGL: the lists still show everything
		}

		return () => {
			scheme.removeEventListener('change', follow);
			created?.remove();
		};
	});

	// MapLibre compares the new style with the old one and changes only what differs.
	$effect(() => {
		map?.setStyle(style());
	});

	$effect(() => {
		const feature = [...(alerts?.features ?? []), ...(streams?.features ?? [])].find(
			({ properties }) => properties.id === selected
		);
		if (!map || !feature || !('coordinates' in feature.geometry)) return;
		const numbers = feature.geometry.coordinates.flat(Infinity as 1) as unknown as number[];
		const bounds = new maplibre.LngLatBounds();
		for (let i = 0; i < numbers.length; i += 2) bounds.extend([numbers[i], numbers[i + 1]]);
		map.fitBounds(bounds, { padding: edges(), maxZoom: 12 });
	});

	/** On phones the panel covers the lower part of the map. */
	function edges() {
		const phone = matchMedia('(max-width: 760px)').matches;
		return { top: 40, left: 32, right: 32, bottom: phone ? innerHeight * 0.45 : 40 };
	}

	function at({ x, y }: maplibre.Point): string | null {
		if (!map) return null;
		const found = map.queryRenderedFeatures(
			[
				[x - 6, y - 6],
				[x + 6, y + 6]
			],
			{ layers: ['streams', 'alerts'] }
		);
		return found[0]?.properties.id ?? null;
	}

	function token(name: string): string {
		// a probe element, because light-dark() is only resolved on a real property
		container.style.color = `var(--${name})`;
		return getComputedStyle(container).color;
	}

	function style(): maplibre.StyleSpecification {
		const theme = dark ? 'black' : 'white';
		const severity: maplibre.ExpressionSpecification = [
			'match',
			['get', 'severity'],
			['extreme', 'severe'],
			token('warning'),
			'moderate',
			token('watch'),
			token('notice')
		];
		const isSelected: maplibre.ExpressionSpecification = ['==', ['get', 'id'], selected ?? ''];
		return {
			version: 8,
			glyphs: `${ASSETS}/fonts/{fontstack}/{range}.pbf`,
			sprite: `${ASSETS}/sprites/v4/${theme}`,
			sources: {
				basemap: {
					type: 'vector',
					url: `pmtiles://${location.origin}/data/basemap.pmtiles`,
					attribution:
						'<a href="https://protomaps.com">Protomaps</a> © <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>'
				},
				areas: { type: 'geojson', data: '/data/areas.geojson' },
				alerts: { type: 'geojson', data: alerts ?? EMPTY },
				streams: { type: 'geojson', data: streams ?? EMPTY }
			},
			layers: [
				...basemap('basemap', namedFlavor(theme), { lang: 'en' }).filter(({ id }) => id !== 'pois'),
				{
					id: 'areas',
					type: 'line',
					source: 'areas',
					paint: { 'line-color': token('ink-soft'), 'line-width': 1.25, 'line-opacity': 0.7 }
				},
				{
					id: 'alerts',
					type: 'fill',
					source: 'alerts',
					paint: { 'fill-color': severity, 'fill-opacity': ['case', isSelected, 0.4, 0.2] }
				},
				{
					id: 'alert-outlines',
					type: 'line',
					source: 'alerts',
					paint: { 'line-color': severity, 'line-width': ['case', isSelected, 3, 1.5] }
				},
				{
					id: 'streams',
					type: 'circle',
					source: 'streams',
					paint: {
						'circle-color': token('accent'),
						'circle-radius': ['case', isSelected, 9, 5],
						'circle-stroke-color': token('paper'),
						'circle-stroke-width': 1.5
					}
				}
			]
		};
	}
</script>

<div class="map" bind:this={container} role="region" aria-label="Map of Northern Virginia"></div>
{#if failed}
	<p class="failed">This browser can't draw the map. Everything on it is in the list.</p>
{/if}

<style>
	.map,
	.failed {
		position: absolute;
		inset: 0;
	}

	.failed {
		display: grid;
		place-items: center;
		padding: var(--space-4);
		color: var(--ink-soft);
	}

	.map :global(.maplibregl-ctrl-attrib) {
		background: color-mix(in srgb, var(--paper) 80%, transparent);
		color: var(--ink-soft);
	}

	.map :global(.maplibregl-ctrl-attrib a) {
		color: inherit;
	}

	@media (prefers-color-scheme: dark) {
		.map :global(.maplibregl-ctrl-group) {
			filter: invert(1);
		}
	}

	@media (max-width: 760px) {
		.map :global(.maplibregl-ctrl-bottom-right) {
			bottom: 42dvh;
		}
	}
</style>
