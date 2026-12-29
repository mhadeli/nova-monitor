<script lang="ts">
	import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
	import type { Geometry } from 'geojson';
	import * as maplibre from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { Protocol } from 'pmtiles';
	import { resolve } from '$app/paths';
	import { onMount, tick } from 'svelte';
	import Details from './Details.svelte';
	import {
		dots,
		find,
		groupRadius,
		MEASURES,
		SEVERITY,
		type Key,
		type Layers,
		type Measure
	} from './layers.ts';

	type Expression = maplibre.ExpressionSpecification;
	type Selection = { key: Key; id: string };

	let {
		layers,
		radar,
		measure,
		now,
		chosen = $bindable()
	}: {
		/** the layers to draw */
		layers: Layers;
		/** draw live rain over the map */
		radar: boolean;
		measure: Measure;
		now: Date;
		/** set by the panels to show one item */
		chosen: Selection | null;
	} = $props();

	const REGION: maplibre.LngLatBoundsLike = [-77.97, 38.5, -77.03, 39.33];
	// shortcut: map label fonts and icons load from Protomaps' site, copy them to our storage when we deploy
	const ASSETS = 'https://protomaps.github.io/basemaps-assets';
	// Straight from the National Weather Service, because a copy would always be behind.
	const RADAR =
		'https://opengeo.ncep.noaa.gov/geoserver/conus/conus_bref_qcd/ows?service=WMS&version=1.3.0' +
		'&request=GetMap&layers=conus_bref_qcd&styles=&format=image/png&transparent=true' +
		'&crs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}';
	const EMPTY = { type: 'FeatureCollection' as const, features: [] };
	/** What a click can hit, from the top down. */
	const CLICKABLE: Key[] = ['streams', 'crime', 'weather', 'homes'];

	let container: HTMLDivElement;
	let content: HTMLDivElement;
	let map = $state.raw<maplibre.Map>();
	let popup: maplibre.Popup;
	let failed = $state(false);

	/** Everything under the last click, and which of it the pop-up shows. */
	let hits = $state.raw<Selection[]>([]);
	let index = $state(0);
	const hit = $derived(hits[index]);
	const item = $derived(hit && find(layers, hit.key, hit.id));
	/** News is drawn only while it is open: most stories cover a whole county or more. */
	const story = $derived(
		item?.key === 'news' || item?.key === 'official'
			? { type: 'Feature' as const, geometry: item.geometry, properties: {} }
			: EMPTY
	);

	onMount(() => {
		maplibre.setWorkerUrl(workerUrl);
		maplibre.addProtocol('pmtiles', new Protocol().tile);
		popup = new maplibre.Popup({ closeOnClick: false, maxWidth: '320px', anchor: 'bottom' });
		popup.on('close', () => (hits = []));
		let created: maplibre.Map | undefined;
		try {
			created = new maplibre.Map({
				container,
				style: style(),
				bounds: REGION,
				fitBoundsOptions: { padding: edges() },
				minZoom: 7,
				maxZoom: 17,
				dragRotate: false,
				attributionControl: { compact: false }
			});
			created.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
			created.on('click', (event) => show(under(event.point), event.lngLat));
			created.on('mousemove', (event) => {
				created!.getCanvas().style.cursor = under(event.point).length ? 'pointer' : '';
			});
			created.setMissingStyleImageResolver((id) => {
				if (id.startsWith('crime-')) created!.addImage(id, dot(token(id)), { pixelRatio: 2 });
			});
			created.once('style.load', () => (map = created));
		} catch {
			failed = true; // no WebGL: the panels still show everything
		}

		return () => created?.remove();
	});

	// MapLibre compares the new style with the old one and changes only what differs.
	$effect(() => {
		map?.setStyle(style());
	});

	// Something was chosen in a panel: go there and open it.
	$effect(() => {
		const target = chosen && map && find(layers, chosen.key, chosen.id);
		if (!target) return;
		const bounds = extent(target.geometry);
		const selection = chosen!;
		chosen = null;
		popup.remove();
		scrollTo({ top: 0 }); // on phones the map may be scrolled out of view
		map!.once('moveend', () => show([selection], bounds.getCenter()));
		map!.fitBounds(bounds, { padding: edges(), maxZoom: 13 });
	});

	// The layer was switched off, or the alert ended.
	$effect(() => {
		if (hit && !item) popup.remove();
	});

	function show(found: Selection[], at: maplibre.LngLat) {
		if (!found.length) {
			popup.remove();
			return;
		}
		popup.remove(); // clears hits, so set them after
		hits = found;
		index = 0;
		popup.setLngLat(at).setDOMContent(content).addTo(map!);
		tick().then(reveal);
	}

	/** Slide the map until the whole pop-up can be seen. */
	function reveal() {
		const box = popup.getElement()?.getBoundingClientRect();
		if (!box) return;
		const area = container.getBoundingClientRect();
		const gap = 12;
		const x = Math.min(0, box.left - area.left - gap) + Math.max(0, box.right - area.right + gap);
		const y = Math.min(0, box.top - area.top - gap) + Math.max(0, box.bottom - area.bottom + gap);
		if (x || y) map!.panBy([x, y]);
	}

	function under({ x, y }: maplibre.Point): Selection[] {
		if (!map) return [];
		// points are small, so allow a near miss; areas need a direct hit
		const near: [[number, number], [number, number]] = [
			[x - 5, y - 5],
			[x + 5, y + 5]
		];
		const found = [
			...map.queryRenderedFeatures(near, { layers: ['streams', 'crime'] }),
			...map.queryRenderedFeatures([x, y], { layers: ['weather', 'homes'] })
		];
		const unique = new Map(found.map((f) => [f.properties.id, { key: f.layer.id as Key, id: f.properties.id }]));
		return [...unique.values()].sort((a, b) => CLICKABLE.indexOf(a.key) - CLICKABLE.indexOf(b.key));
	}

	function extent(geometry: Geometry): maplibre.LngLatBounds {
		const bounds = new maplibre.LngLatBounds();
		if (!('coordinates' in geometry)) return bounds;
		const numbers = geometry.coordinates.flat(Infinity as 1) as unknown as number[];
		for (let i = 0; i < numbers.length; i += 2) bounds.extend([numbers[i], numbers[i + 1]]);
		return bounds;
	}

	/** On wide screens the layer list covers the left side of the map. */
	function edges() {
		const wide = matchMedia('(min-width: 901px)').matches;
		return { top: 24, left: wide ? 280 : 24, right: 48, bottom: 32 };
	}

	function dot(color: string): ImageData {
		const context = new OffscreenCanvas(18, 18).getContext('2d')!;
		context.arc(9, 9, 7, 0, 2 * Math.PI);
		context.fillStyle = color;
		context.fill();
		context.lineWidth = 2;
		context.strokeStyle = token('paper');
		context.stroke();
		return context.getImageData(0, 0, 18, 18);
	}

	function token(name: string): string {
		// read through a real property, because light-dark() is only resolved there
		container.style.color = `var(--${name})`;
		return getComputedStyle(container).color;
	}

	function style(): maplibre.StyleSpecification {
		// the theme's own names are too faint once a layer is under them
		const flavor = { ...namedFlavor('dark'), city_label: '#d3d8da', subplace_label: '#a3acb0' };
		const base = basemap('basemap', flavor, { lang: 'en' }).filter(
			({ id }) => id !== 'pois'
		);
		const roads = base.findIndex(({ id }) => id.startsWith('roads_tunnels'));
		const labels = base.findIndex(({ type }) => type === 'symbol');

		const severity: Expression = [
			'match',
			['get', 'severity'],
			...Object.entries(SEVERITY).flatMap(([name, color]) => [name, token(color)]),
			token('notice')
		] as unknown as Expression;
		const [lowest, ...steps] = MEASURES[measure].steps;
		const value: Expression = [
			'step',
			['get', measure],
			token(lowest.color),
			...steps.flatMap(({ from, color }) => [from, token(color)])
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
			['==', ['get', 'id'], hit?.id ?? ''],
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
					url: `pmtiles://${location.origin}${resolve('/')}data/basemap.pmtiles`,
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
				areas: { type: 'geojson', data: `${resolve('/')}data/areas.geojson` },
				dots: { type: 'geojson', data: layers.crime ? dots(layers.crime) : EMPTY },
				story: { type: 'geojson', data: story },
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
						'fill-outline-color': token('paper')
					}
				},
				...base.slice(roads, labels),
				{
					id: 'areas',
					type: 'line',
					source: 'areas',
					paint: { 'line-color': token('ink'), 'line-width': 1.5, 'line-opacity': 0.55 }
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
					paint: { 'fill-color': token('accent'), 'fill-opacity': 0.25 }
				},
				{
					id: 'story-outline',
					type: 'line',
					source: 'story',
					paint: { 'line-color': token('accent'), 'line-width': 4 }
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
						'circle-color': token('ink'),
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
						'circle-color': token('paper'),
						'circle-stroke-color': token('stream'),
						'circle-stroke-width': 3
					}
				}
			]
		};
	}
</script>

<div class="map" bind:this={container} role="region" aria-label="Map of Northern Virginia"></div>
{#if failed}
	<p class="failed">This browser can't draw the map. Everything on it is in the panels.</p>
{/if}

<!-- MapLibre moves this into its pop-up -->
<div hidden>
	<div class="popup" bind:this={content}>
		{#if hits.length > 1}
			<div class="pager">
				<button aria-label="Previous" disabled={index === 0} onclick={() => index--}>‹</button>
				{index + 1} of {hits.length} here
				<button aria-label="Next" disabled={index === hits.length - 1} onclick={() => index++}>
					›
				</button>
			</div>
		{/if}
		{#if item}
			<Details {item} layer={layers[item.key]!} {now} />
		{/if}
	</div>
</div>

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

	.popup {
		display: grid;
		gap: var(--space-2);
		max-height: min(340px, 45dvh);
		overflow-y: auto;
		padding: var(--space-3);
		color: var(--ink);
		font: var(--text-small) / 1.45 var(--font);
	}

	.pager {
		display: flex;
		align-items: center;
		gap: var(--space-2);
		color: var(--ink-soft);
	}

	.pager button {
		width: 28px;
		height: 28px;
		border: 1px solid var(--rule);
		border-radius: 6px;
		background: none;
		cursor: pointer;
	}

	.pager button:disabled {
		opacity: 0.4;
		cursor: default;
	}

	/* above the zoom buttons, which would cover its close button on phones */
	.map :global(.maplibregl-popup) {
		z-index: 3;
	}

	.map :global(.maplibregl-popup-content) {
		padding: 0;
		border-radius: 10px;
		background: var(--paper);
		box-shadow: 0 4px 20px rgb(0 0 0 / 0.25);
	}

	.map :global(.maplibregl-popup-close-button) {
		width: 32px;
		height: 32px;
		border-radius: 0 10px 0 0;
		color: var(--ink);
		font-size: 20px;
	}

	.map :global(.maplibregl-popup-tip) {
		border-top-color: var(--paper);
		border-bottom-color: var(--paper);
	}

	.map :global(.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
		border-color: transparent var(--paper) transparent transparent;
	}

	.map :global(.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
		border-color: transparent transparent transparent var(--paper);
	}

	.map :global(.maplibregl-ctrl-attrib) {
		background: color-mix(in srgb, var(--paper) 80%, transparent);
		color: var(--ink-soft);
	}

	.map :global(.maplibregl-ctrl-attrib a) {
		color: inherit;
	}

	.map :global(.maplibregl-ctrl-group) {
		filter: invert(1);
	}
</style>
