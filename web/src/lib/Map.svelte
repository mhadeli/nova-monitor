<script lang="ts">
	import type { Geometry } from 'geojson';
	import * as maplibre from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { Protocol } from 'pmtiles';
	import { onMount, tick } from 'svelte';
	import Details from './Details.svelte';
	import { find, type Key } from './layers.ts';
	import { AREAS, CLICKABLE, mapStyle, POINTS, type MapContent } from './mapStyle.ts';

	type Selection = { key: Key; id: string };

	let {
		layers,
		measure,
		now,
		chosen = $bindable()
	}: MapContent & {
		now: Date;
		/** set by the panels to show one item */
		chosen: Selection | null;
	} = $props();

	const REGION: maplibre.LngLatBoundsLike = [-77.97, 38.5, -77.03, 39.33];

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
		item?.key === 'news' || item?.key === 'official' ? item.geometry : undefined
	);
	const style = () => mapStyle({ layers, measure }, hit?.id, story, token);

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

	// The layer was switched off, or the item is no longer in it.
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
			...map.queryRenderedFeatures(near, { layers: POINTS }),
			...map.queryRenderedFeatures([x, y], { layers: AREAS })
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
