<script lang="ts">
	import type { Geometry } from 'geojson';
	import * as maplibre from 'maplibre-gl';
	import 'maplibre-gl/dist/maplibre-gl.css';
	import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
	import { Protocol } from 'pmtiles';
	import { onMount, tick } from 'svelte';
	import Details from './Details.svelte';
	import { hint } from './describe.ts';
	import { AREAS, find, type Key } from './layers.ts';
	import { CLICKABLE, mapStyle, POINTS, type MapContent } from './mapStyle.ts';

	type Selection = { key: Key; id: string };

	let {
		layers,
		measure,
		dark,
		highlight,
		level,
		roads,
		now,
		chosen = $bindable()
	}: MapContent & {
		now: Date;
		/** set by the panels to show one item */
		chosen: Selection | null;
	} = $props();

	const REGION: maplibre.LngLatBoundsLike = [-77.97, 38.5, -77.03, 39.33];
	/** What the base map covers, as in the Makefile. Past it there is nothing to see. */
	const BOUNDS: maplibre.LngLatBoundsLike = [-79.6, 37.8, -75, 40];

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
	/** What the mouse is on: one point, or the areas there. Touch screens have no such thing. */
	let hover = $state.raw<{ x: number; y: number; flip: boolean; found: Selection[] } | null>(null);
	const hoverKey = $derived(hover?.found[0].key);
	const hoverId = $derived(hover?.found[0].id);
	const hints = $derived(
		(hits.length ? [] : (hover?.found ?? []))
			.map(({ key, id }) => find(layers, key, id))
			.filter((item) => item !== undefined)
			.map((item) => hint(item, now, measure, highlight))
	);
	const style = () => mapStyle({ layers, measure, dark, highlight, level, roads }, item?.geometry, token);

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
				maxBounds: BOUNDS,
				minZoom: 7,
				maxZoom: 17,
				dragRotate: false,
				attributionControl: { compact: false }
			});
			created.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
			created.on('click', (event) => show(under(event.point), event.lngLat));
			created.on('mousemove', (event) => {
				const all = under(event.point);
				const found = POINTS.includes(all[0]?.key) ? all.slice(0, 1) : all;
				created!.getCanvas().style.cursor = found.length ? 'pointer' : '';
				const mouse = matchMedia('(hover: hover)').matches;
				const { x, y } = event.point;
				hover = found.length && mouse ? { found, x, y, flip: x > container.clientWidth / 2 } : null;
			});
			created.on('mouseout', () => (hover = null));
			created.setMissingStyleImageResolver((id) => {
				const [kind, color, opacity] = id.split(' ');
				if (kind === 'hatch') created!.addImage(id, hatch(), { pixelRatio: 2 });
				if (kind === 'badge') created!.addImage(id, badge(color, Number(opacity)), { pixelRatio: 2 });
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

	// Outline the area under the mouse.
	$effect(() => {
		if (!map || !hoverKey || !hoverId || !AREAS.includes(hoverKey)) return;
		const area = { source: hoverKey, id: hoverId };
		map.setFeatureState(area, { hover: true });
		return () => map!.removeFeatureState(area);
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
		return { top: 24, left: wide ? 296 : 24, right: 48, bottom: 32 };
	}

	/** Stripes for areas without data. Three lines, so the squares join without a seam. */
	function hatch(): ImageData {
		const context = new OffscreenCanvas(12, 12).getContext('2d')!;
		context.strokeStyle = token('ink-soft');
		context.lineWidth = 1.5;
		for (const x of [-6, 6, 18]) {
			context.moveTo(x - 8, 14);
			context.lineTo(x + 8, -2);
		}
		context.stroke();
		return context.getImageData(0, 0, 12, 12);
	}

	/** A circle for a number, in a shade of the crime legend. */
	function badge(color: string, opacity: number): ImageData {
		const context = new OffscreenCanvas(52, 52).getContext('2d')!;
		context.arc(26, 26, 23, 0, 2 * Math.PI);
		context.fillStyle = token('paper');
		context.fill();
		context.fillStyle = token(color);
		context.globalAlpha = opacity;
		context.fill();
		context.globalAlpha = 1;
		context.lineWidth = 2.5;
		context.strokeStyle = token('ink');
		context.stroke();
		return context.getImageData(0, 0, 52, 52);
	}

	function token(name: string): string {
		// read through a real property, because light-dark() is only resolved there
		container.style.color = `var(--${name})`;
		return getComputedStyle(container).color;
	}
</script>

<div class={['map', dark && 'dark']} bind:this={container} role="region" aria-label="Map of Northern Virginia"></div>
{#if hover && hints.length}
	<!-- a shortcut for the mouse: the panels and pop-ups say the same -->
	<p
		class={['hint', hover.flip && 'flip']}
		style:left="{hover.x}px"
		style:top="{hover.y}px"
		aria-hidden="true"
	>
		{#each hints as [name, value], i (i)}
			{#if name !== hints[i - 1]?.[0]}<span>{name}</span>{/if}
			{#if value}<strong>{value}</strong>{/if}
		{/each}
	</p>
{/if}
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

	.hint {
		position: absolute;
		z-index: 1;
		width: max-content;
		max-width: 240px;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--ink);
		color: var(--paper);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
		font-size: var(--text-tiny);
		line-height: 1.35;
		pointer-events: none;
		translate: 14px 14px;
	}

	.hint.flip {
		translate: calc(-100% - 14px) 14px;
	}

	.hint span,
	.hint strong {
		display: block;
	}

	.hint strong {
		font-size: var(--text-small);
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

	.map.dark :global(.maplibregl-ctrl-group) {
		filter: invert(1);
	}
</style>
