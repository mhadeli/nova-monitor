<script lang="ts">
	import { layers as basemap, namedFlavor } from '@protomaps/basemaps';
	import type { Geometry } from 'geojson';
	import * as maplibre from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { Protocol } from 'pmtiles';
	import { onMount, tick } from 'svelte';
	import Details from './Details.svelte';
	import { find, HOME_STEPS, SEVERITY, TARGETS, type Key, type Layers } from './layers.ts';

	type Expression = maplibre.ExpressionSpecification;
	type Selection = { key: Key; id: string };

	let {
		layers,
		now,
		chosen = $bindable()
	}: {
		/** the layers to draw */
		layers: Layers;
		now: Date;
		/** set by the panel to show one item */
		chosen: Selection | null;
	} = $props();

	const REGION: maplibre.LngLatBoundsLike = [-77.97, 38.5, -77.03, 39.33];
	// shortcut: map label fonts and icons load from Protomaps' site, copy them to our storage when we deploy
	const ASSETS = 'https://protomaps.github.io/basemaps-assets';
	const EMPTY = { type: 'FeatureCollection' as const, features: [] };
	/** What a click can hit, from the top down. */
	const CLICKABLE: Key[] = ['schools', 'streams', 'crime', 'weather', 'homes'];

	let container: HTMLDivElement;
	let content: HTMLDivElement;
	let map = $state.raw<maplibre.Map>();
	let popup: maplibre.Popup;
	let dark = $state(false);
	let failed = $state(false);

	/** Everything under the last click, and which of it the pop-up shows. */
	let hits = $state.raw<Selection[]>([]);
	let index = $state(0);
	const hit = $derived(hits[index]);
	const item = $derived(hit && find(layers, hit.key, hit.id));

	onMount(() => {
		const scheme = matchMedia('(prefers-color-scheme: dark)');
		const follow = () => (dark = scheme.matches);
		follow();
		scheme.addEventListener('change', follow);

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

	// Something was chosen in the panel: go there and open it.
	$effect(() => {
		const target = chosen && map && find(layers, chosen.key, chosen.id);
		if (!target) return;
		const bounds = extent(target.geometry);
		const selection = chosen!;
		chosen = null;
		popup.remove();
		scrollTo({ top: 0 }); // on phones the panel may be covering the map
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
		const y =
			Math.min(0, box.top - area.top - gap) +
			Math.max(0, box.bottom - area.bottom + edges().bottom);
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
			...map.queryRenderedFeatures(near, { layers: ['schools', 'streams', 'crime'] }),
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

	/** On phones the panel covers the lower part of the map. */
	function edges() {
		const phone = matchMedia('(max-width: 760px)').matches;
		return { top: 40, left: 32, right: 32, bottom: phone ? innerHeight * 0.42 : 40 };
	}

	function token(name: string): string {
		// read through a real property, because light-dark() is only resolved there
		container.style.color = `var(--${name})`;
		return getComputedStyle(container).color;
	}

	function style(): maplibre.StyleSpecification {
		const theme = dark ? 'dark' : 'light';
		// the dark theme's own names are too faint once a layer is under them
		const names = dark ? { city_label: '#d3d8da', subplace_label: '#a3acb0' } : {};
		const flavor = { ...namedFlavor(theme), ...names };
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
		const targets: Expression = [
			'match',
			['get', 'targets_met'],
			...TARGETS.flatMap(({ met, color }) => [met, token(color)]),
			token('none')
		] as unknown as Expression;
		const [lowest, ...steps] = HOME_STEPS;
		const value: Expression = [
			'step',
			['get', 'home_value'],
			token(lowest.color),
			...steps.flatMap(({ from, color }) => [from, token(color)])
		] as unknown as Expression;
		const most = Math.max(1, ...(layers.crime?.features.map((f) => f.properties.reports) ?? []));
		const isOpen = (yes: number, no: number | Expression): Expression => [
			'case',
			['==', ['get', 'id'], hit?.id ?? ''],
			yes,
			no
		];
		const label = { 'text-color': token('ink'), 'text-halo-color': token('paper') };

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
						'fill-opacity': isOpen(0.85, dark ? 0.4 : 0.6), // light enough to read the place names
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
				...base.slice(labels),
				{
					id: 'crime',
					type: 'circle',
					source: 'crime',
					layout: { 'circle-sort-key': ['-', ['get', 'reports']] },
					paint: {
						// area, not width, follows the count
						'circle-radius': ['+', 9, ['*', 17, ['sqrt', ['/', ['get', 'reports'], most]]]],
						'circle-color': token('crime'),
						'circle-opacity': isOpen(1, 0.8),
						'circle-stroke-color': token('paper'),
						'circle-stroke-width': 1.5
					}
				},
				{
					id: 'crime-count',
					type: 'symbol',
					source: 'crime',
					layout: {
						'text-field': ['to-string', ['get', 'reports']],
						'text-font': ['Noto Sans Medium'],
						'text-size': 12,
						'text-allow-overlap': true
					},
					paint: { 'text-color': '#fff' }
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
				},
				{
					id: 'schools',
					type: 'circle',
					source: 'schools',
					paint: {
						'circle-radius': [
							'interpolate',
							['linear'],
							['zoom'],
							8,
							isOpen(7, 3),
							11,
							isOpen(9, 5),
							14,
							isOpen(13, 9)
						],
						'circle-color': targets,
						'circle-stroke-color': token('paper'),
						'circle-stroke-width': 1.25
					}
				},
				{
					id: 'school-names',
					type: 'symbol',
					source: 'schools',
					minzoom: 12.5,
					layout: {
						'text-field': ['get', 'name'],
						'text-font': ['Noto Sans Medium'],
						'text-size': 12,
						'text-anchor': 'top',
						'text-offset': [0, 0.9],
						'text-optional': true
					},
					paint: { ...label, 'text-halo-width': 1.5 }
				}
			]
		};
	}
</script>

<div class="map" bind:this={container} role="region" aria-label="Map of Northern Virginia"></div>
{#if failed}
	<p class="failed">This browser can't draw the map. Everything on it is in the lists.</p>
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

	@media (prefers-color-scheme: dark) {
		.map :global(.maplibregl-ctrl-group) {
			filter: invert(1);
		}
	}

	@media (max-width: 760px) {
		.map :global(.maplibregl-ctrl-bottom-right) {
			bottom: 40dvh;
		}
	}
</style>
